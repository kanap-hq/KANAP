# Plaid Architecture

Metadata
- Purpose: Explain how Plaid is implemented as Kadratis's AI agent and agentic control plane
- Audience: Engineers, architects, technical IT leaders
- Status: current
- Owner: Engineering
- Last Updated: 2026-06-13

**Related Documentation**:
- [architecture.md](architecture.md) - Overall Kadratis architecture, tenancy, RLS, and runtime model
- [features/components/plaid-read-coverage-review.md](features/components/plaid-read-coverage-review.md) - Plaid read coverage

---

## Summary

Plaid is the native AI agent in Kadratis. It uses the governed IT system of record
as its context, exposes typed tools to the model, executes those tools through
tenant-scoped services, and gates mutations through durable previews and
approvals. The control-plane layer records runs, steps, tool executions,
evidence, action requests, approvals, policy decisions, and external capability
contracts so Plaid can move from "answering questions" toward governed action
across the IT environment.

## Core Idea

An IT agent is only dependable when it can reason from a trustworthy source of
truth. Kadratis is that source of truth: budgets, applications, assets, interfaces,
connections, projects, requests, tasks, suppliers, contracts, locations, and
knowledge all live in one tenant-isolated model.

Plaid does not bypass that model. It reads through typed AI tools, uses the same
RBAC and RLS boundaries as the application, and writes through preview objects
that must be approved before execution. That is the difference between a clever
assistant and an operational agent: the agent can act because the action is
grounded, scoped, reviewable, and auditable.

## Architecture At A Glance

```mermaid
flowchart TD
  User[User in Kadratis chat] --> Chat[AiChatController]
  Chat --> Orchestrator[AiChatOrchestratorService]
  Orchestrator --> Provider[LLM provider adapter]
  Provider --> Orchestrator
  Orchestrator --> Dispatcher[AiCapabilityDispatcherService]
  Dispatcher --> Registry[AiCapabilityRegistry]
  Registry --> DomainTools[AiToolRegistry and Kadratis services]
  Registry --> Providers[Provider capability contracts]
  Registry --> ExternalMcp[External MCP bridge]
  Dispatcher --> Runs[(ai_runs / ai_run_steps / ai_tool_executions)]
  Dispatcher --> Evidence[(ai_evidence)]
  DomainTools --> Previews[(ai_mutation_previews)]
  Previews --> Approvals[(ai_action_requests / ai_approvals)]
  Approvals --> DomainTools

  McpClient[External MCP client] --> Mcp[AiMcpController]
  Mcp --> Exposure[AiMcpExposureService]
  Exposure --> Dispatcher
```

The same dispatcher path is used from chat and MCP in the current
implementation. Chat can use read and write-preview capabilities. Kadratis MCP
only exposes read-only capabilities today.

## Chat Runtime

The chat endpoint is `POST /ai/chat/stream` in
`backend/src/ai/ai-chat.controller.ts`. It builds an AI execution context with
tenant, user, request, and surface metadata, then delegates to
`AiChatOrchestratorService`.

The orchestrator:

- validates chat access through `AiPolicyService`
- resolves the provider source, model, API key, and endpoint from tenant or
  platform AI settings
- resolves the time zone from the optional `time_zone` body field (sent by the
  chat frontend), the user's notification preference, then UTC
- loads conversation history, user profile context, attachments, and pending
  previews
- selects a context profile from the latest turn, for example read, entity
  inspection, document write, task write, financial write, relation write, or
  web
- builds the system prompt with current user context, readable entity types,
  tool guidance, write-preview guidance, and writable field summaries
- streams the model response and buffers provider-native tool calls
- executes each tool call through `AiCapabilityDispatcherService`
- writes every date-time value in a tool result in the user's time zone with an
  explicit offset (`2026-06-02T07:50:00+02:00`); date-only values keep their
  calendar day
- opens each message of the person with the date and time it was sent, in their
  zone (`ai-message-date.util.ts`). The system prompt gives the zone and no clock,
  so it and the earlier messages stay the same at the next question and the
  providers reuse them from their prompt cache
- injects tool results, preview events, context items, activity events, and final
  assistant text back into the stream

The loop is bounded by `MAX_TOOL_ITERATIONS = 20`. Every turn but a
greeting or a web lookup offers all the tools the person may use, so that a request
the context profile misreads can still be carried out. The definitions keep one order
whatever the profile, which lets the providers reuse them from their prompt cache; the
system prompt lists the tool names alone, the profile's own first.

MCP reads the dispatcher output directly, so it keeps the ISO UTC values
(`2026-06-02T05:50:00.000Z`): an external client gets an unambiguous instant.

## Context Engineering

Plaid context comes from the system of record, not a free-form database dump.
The main context layers are:

- **Current user and tenant context** from the authenticated request.
- **Readable entity types** from `AiPolicyService.listReadableEntityTypes`.
- **Conversation history and previews** from `AiConversationService` and
  `AiMutationPreviewService`.
- **Structured read tools** from `AiToolRegistry`, `AiQueryExecutor`, and
  `AiAggregateExecutor`.
- **Relationship context** from `AiEntityService.getEntityContext`.
- **Knowledge context** from `KnowledgeService`, including document search and
  document detail DTOs.

The query executor strips internal fields such as tenant IDs, object keys, file
paths, secrets, tokens, API keys, and encrypted fields before returning detail
payloads to the model.

## Kadratis Data Tools

Plaid can currently read these entity families:

`accounts`, `analytics_axes`, `analytics_categories`, `applications`, `assets`,
`budget_lines`, `business_processes`, `chargeback`, `chargeback_lines`,
`chart_of_accounts`, `companies`, `connections`, `contacts`, `contracts`,
`cost_centers`, `data_access`, `departments`,
`documents`, `exchange_rates`, `incidents`, `interfaces`, `locations`, `projects`, `requests`,
`role_permissions`, `roles`, `suppliers`, `support_deadlines`, `support_gaps`,
`tasks`, `technologies`, `technology_versions`, `users`, `vulnerabilities`, and
`working_day_calendars`.

`budget_lines` is one family for the OPEX and CAPEX lines of `spend_items`
(`nature`, `opex` or `capex`). A question without a nature covers both;
`nature` filters, sorts and groups, and every detail or row says which nature
the line is. The references are `BL-n`; a typed `OPX-n` or `CPX-n` is accepted
as an input reference and resolves to the same line.

`search_all` searches every family of the search index (`AI_SEARCH_ENTITY_TYPES`
in `ai.types.ts`) and three reference data families without an index
(`AI_SEARCH_REFERENCE_ENTITY_TYPES`): `cost_centers`, `working_day_calendars`
and `analytics_axes`, by code and by name. It leaves out `vulnerabilities`,
`technology_versions`, `support_gaps`, `support_deadlines`, `roles`,
`role_permissions`, `data_access`, `chargeback`, `chargeback_lines` and
`exchange_rates`. `AI_QUERY_ENTITY_TYPES` lists every family the read tools
take; the families with no detail of their own are filtered out of
`AI_DETAIL_ENTITY_TYPES`.

The reference data search runs through the reads of the families
(`AiQueryExecutor.searchReferenceData`), for the families the person reads
(`listReadableEntityTypes`) and that `entity_types` keeps: the family's quick
search (`q`), then the rows whose code or name holds the query. The path of a
cost center does not count, so a group's name does not bring back the whole
group. An exact code or name, without case, gets the score of a reference (4),
a part of one the score of a label (3), on the scale of the index query; at
most five rows per family join the first page, and `total` counts every
match. Each family runs in its own savepoint: one that fails is named in
`failed_entity_types` and in a sentence of `warnings`, and the answer is
marked incomplete.

`get_entity_context` takes `applications`, `assets`, `projects`, `requests`,
`tasks`, `technologies`, `utilities`, `contracts` and `business_processes`
(`AI_CONTEXT_ENTITY_TYPES` in `ai.types.ts`). A business process comes with its
owners, parent and sub-processes, and the applications, requests and projects its
page lists, read by the page's own queries: those of a sub-process name it in
`via_sub_process`. A family the person does not read is in `fields_withheld`, one
narrowed to a Business Contributor's participation in `fields_partial`, and a
group present with a `total` of 0 is empty.

The core read tools are:

- `search_all`
- `describe_entity_filters`
- `query_entities`
- `aggregate_entities`
- `get_filter_values`
- `get_application_classification_catalog`
- `get_entity_detail`
- `get_entity_context`
- `get_entity_comments`
- `get_roadmap` (forecast finishes and planned workload on the portfolio roadmap)
- `get_record_history` (the History tab of one record, for the families that have one;
  the other families are refused in words)
- `search_knowledge`
- `get_document` (both give the document's page, `page_url`: a path in the chat,
  absolute on MCP)
- `list_help_topics` and `read_help_section` (the user manual, for every person who
  may use the assistant)
- `find_setting` (where a setting is set, from the settings page registry, for every
  person who may use the assistant)
- `get_vulnerability_updates` (what to update against the open vulnerabilities, the first to make first:
  the lines of the "To update" view, or one of them with its servers, applications and CVE)
- `search_cve_names` (the products published on CVE.org, the catalog entries that match and
  the technology each one leads to, with the technologies' read right; `enabled: false` when
  the installation does not receive the list)
- `get_software_inventory` (what the software inventories found on the servers, what waits for a
  person and what Apply would write, with the right to administer the infrastructure; an
  application the person cannot read is counted, never named)
- `web_search`, when the feature and tenant setting are enabled

Structured query and aggregate tools are authoritative for counts, filters, and
complete lists. Discovery tools are intentionally treated as ranked and
incomplete.

`search_all` and the chat @-mention picker read the `search_index` table. Each
hit carries a few metadata keys from the row's `extra_json`, listed per entity
type in `SEARCH_INDEX_METADATA_KEYS` (`ai-entity.service.ts`). The search
index keeps one `entity_type` per budget line nature (`spend_items`,
`capex_items`, the values its SQL functions, triggers and RLS policy use); the
AI family maps both to `budget_lines` with the line's `nature` in its
metadata, and maps `budget_lines` back to the two index types on input. Budget
lines are also found by the names of their analytics values,
accent-insensitive, on the enabled dimensions used for the line's type (the
ones its drawer shows). Dimension names are not indexed. Their `analytics` key
lists the values the line holds, in dimension order, for example
`Nature de coût: Matériel; Récurrence: Récurrent` (null when the line holds
none). Setting, changing or clearing a line's values refreshes its entry
at once. A value renamed, or a dimension renamed, disabled, past its end of
validity, restricted to one line type or reordered, reaches the entry at the
line's next write or at the daily rebuild of the index (migration
`1853940000000`; see "Knowledge" in `architecture.md`).

Application classification has a dedicated catalog read. `get_application_classification_catalog`
uses the tenant and `applications:reader` scope and returns business levels
(with the optional downtime that documents each level), cyber levels, data
classes, recovery waves, explicit ranks/orders and deprecation flags, ordered
from most to least severe. It is authoritative for labels and ranks;
`get_filter_values` only reports values observed on accessible applications.
Application queries can filter, sort, group, aggregate, and count business
level/rank, cyber level/rank, data class, recovery wave/order, RTO, RPO, and
review state.

Codes of a list come with their names (`backend/src/ai/ai-code-names.ts`), in the
person's language, else the chat screen's, else the workspace's (the MCP server:
the person behind the key, else the workspace): `<field>_name` beside a field,
`key_name` beside a group, `names` beside filter values, `before_label` and
`after_label` in a history entry. A set filter on a named field of `query_entities`
or `aggregate_entities` takes the name in any of the four languages as well as the
stored value: the server reads it as that value. A value that names nothing is
listed in `filter_values_unknown`, with the accepted values and their names when
they are few. A budget line's detail gives `allocation_by_year`, the method each
of the five years applies, the workspace's default for a year without a version.

### Query contract

`query_entities` and `aggregate_entities` translate the model's fields through
one registry per family (`backend/src/ai/query/registries/`) and call the
family's list service, the one behind its grid. A registry advertises its filter
fields (`fields`) and its sort fields (`sortFields`, which also holds `label`,
`created_at` and `updated_at` on every family with its own record; the two End
of support report families are computed rows and carry no `created_at`).
`describe_entity_filters` returns both, with `sort_fields` and `default_sort`;
it counts them as `fields_total` and `fields_returned`, never a bare `total` a
model could read as a number of records.

Nothing the model asks for is dropped silently:

- a filter field the registry does not know, or a value it cannot express,
  is named in `filters_ignored`, and the query returns no items
  (`status: invalid_filter`);
- a sort field the registry does not know is named in `sort_ignored`; the
  items come in the default order, `sort` says which, `sortable_fields` lists
  the fields the family takes, and `complete` is false; a field withheld for
  lack of a right (the consolidation account without the right on accounts)
  also comes with its entry of `fields_withheld`, the reason in words;
- every result carries `sort`, the order of its items.

Plaid chat attaches a blocking validation to either case
(`ai-tool-result-validation.util.ts`); MCP clients read the fields themselves,
as the tool descriptions tell them.

A list service that does not know a column falls back to its own default
order. `ai-query-registry-contract.integration.spec.ts` keeps registries and
list services in step: for every family it runs each advertised sort (asc and
desc) and each filter on a seeded tenant, records the SQL each call sends, and
fails when a sort sends the same statements in both directions or the same as
an unknown column, when a filter sends the same statements as no filter, or
when either fails. The two report families are read in memory through the
report service: for them the same spec checks the applied filter and the order
the result names, not the statements. It also checks the created_at order on
seeded rows, the `sort_ignored` result and the page sizes. A field that cannot
be filtered or sorted in SQL (a value computed per page, such as an
application's derived user count) stays out of the registry and only appears in
the items' metadata.

Each item carries `created_at` and `updated_at` (null on the two report rows).
Its `summary` is clipped to 300 characters; `get_entity_detail` has the full
text.

### Technologies

Technologies (right `infrastructure`) are read through their own statement,
`listAiTechnologies` (`backend/src/ai/query/ai-technologies.query.ts`), because
several of their fields are computed at read time and still filter, sort and
aggregate:

- `server_count`: servers the technology is installed on directly, retired
  assets left out;
- `application_count`: applications in service that declare it directly, within
  the user's application read scope (a Business Contributor's own); null for a
  user who cannot read applications. It filters and sorts but is no aggregate
  metric, since an aggregate expression cannot carry that scope;
- the support fields, over the versions in use (on a server in service or
  declared by an application in service), each version dated by the rule of the
  End of support report (`versionSupportSql` and `versionInUseSql` in
  `backend/src/technologies/reports/version-support.ts`, the report's own SQL).
  A version's first end is its standard end (its extended end without one), its
  last end the later of the two. Past its last end it is out of support (dated
  by the last end), past its first end only it is in extended support (dated by
  the last end), otherwise it is supported (dated by the first end):
  - `support_status`: the most severe state among the versions in use,
    `out_of_support`, `extended_support` or `supported`; `unknown` when no
    version in use has a date. A question about what is out of support filters
    `out_of_support`; a version in extended support is not out of support;
  - `end_of_standard_support`: the earliest first end;
  - `end_of_support`: the earliest last end, after which that version has no
    support at all (the filter keeps this name);
  - `versions_in_use` (no filter, no sort): one line per technology with each
    version in use, its state and date and its servers in service, the most
    severe first, at most 10 and the others counted.

  Like the report, they count the declarations of every application, whatever
  the user's application read scope: a version declared only by an application
  outside that scope still dates the technology. A spec checks that the
  versions out of support and in extended support are the report's;
- `open_vulnerabilities`: CVE still to review that alert. A version follows its
  technology unless that version has its own setting, and a row with no version
  follows the technology. Operating systems start excluded. null while the
  vulnerability feed is off.

The other fields are `reference` (`TEC-n`), `name`, `family`, `publisher`,
`hosting_type`, `lifecycle` and `admin_zone`. `publisher` filters and groups
without case. The filters also name a version and an owner, both many-to-many
on the technology and read through `EXISTS`, never a column of `technologies`:

- `version`: the exact label of one of its versions, without case (`16` keeps a
  technology with version `16`, never one with `16.4` only); `[null]` keeps a
  technology with no version;
- `owner` (any type), `it_owner`, `business_owner`: the exact display name of a
  user, without case; `[null]` keeps a technology with no owner of that type.
  `get_filter_values` lists the tenant's version labels and owner names, read
  from `technology_versions` and `technology_owners` (`technologyFilterValues`
  in `ai-query.executor.ts`), not from the technology row;
- `it_owner` and `business_owner` group many-to-many, as the incident links do:
  a technology counts once in each of its owners of that type, and a technology
  without an owner of that type is in no group.

`get_entity_detail` adds the versions (end dates, support state and its date,
whether in use, servers in service per version, and its CVE to review: `open_vulnerabilities`
in the alerts, `excluded_vulnerabilities` out of them, the figures of the technology page, null
while the vulnerability feed is off, and instead of a zero when nothing was looked up, as for a
version nothing uses; `may_be_fixed_vulnerabilities`, and the exact numbers in place, `installed_versions`:
number, null where nobody recorded one, servers and applications, three names each, 20 numbers at most), the owners by name, the attachments
(file name, type, size and upload date, never a storage path) and the number of contracts (null for
a user who cannot read contracts, as on the technology page). `get_entity_context` lists the servers the technology
is installed on (version, operating system or not), and, for a user who reads
applications, the applications that declare it and those deduced from the
servers that carry it (`TechnologyReachService`). The context of an asset lists
its technologies (installed or carried); the context of an application lists
its declared and deduced technologies, for a user who reads technologies. These
groups list at most 25 records (`AI_CONTEXT_GROUP_ITEM_LIMIT`) and carry `total`
and `truncated`; the technology context reads only those 25 servers and
applications from the database. The chat's read profile (`read_query`) offers
`get_entity_context` too, so a question that names a server or a technology
without its reference can reach its related records.

### Technology versions

`technology_versions` (right `infrastructure`) is a family of its own, read
through `listAiTechnologyVersions` (`backend/src/ai/query/ai-technologies.query.ts`):
one item per version of a technology, for questions across technologies (which
versions are no longer used, which end in 2027). Fields: `technology` (`TEC-n`),
`technology_name`, `label`, `end_of_standard_support` and `end_of_support` (the
recorded standard and extended ends), `support_status`, `support_date`, `in_use`,
`server_count`, `application_count`, and the technology's `family` and
`lifecycle`. The support state and its date come from the report's rule
(`versionSupportSql`, `versionInUseSql`), through the same
`technologyVersionFiguresColumns` as the technology detail: the rows of this
family and the `versions` of `get_entity_detail` on a technology cannot
disagree. `in_use` is true when the version is installed on a server in service
or declared by an application in service; `server_count` counts the former
(clusters excluded); `application_count` counts the applications in service that
declare this version itself, within the user's application read scope, null
without it, and no aggregate metric. A line is labelled by its technology and its
version (`PostgreSQL 16`).

Filters: `technology` (`TEC-n` or exact name, without case), `label` (exact,
without case), `support_status`, `in_use` (`true` or `false`), the two dates
(blank, ranges), `family`, `lifecycle` and `end_of_support_year` (the year of
`support_date`). Groups: `technology` (by name), `support_status`, `in_use`,
`family`, `lifecycle` and `end_of_support_year`. Metrics: the count, the sum of
`server_count`, and `MIN`/`MAX` of the two dates as `YYYY-MM-DD`.

A version has no reference of its own and no detail: an item's `ref` is its
technology's `TEC-n`, and `get_entity_detail` refuses the family with the reason
(its technology's detail lists every version).

### End of support report

The two lists of the End of support report are families of their own, read
through `EndOfSupportService` (exported by `TechnologiesModule`), the service
behind the report's two tabs: never a second formula, no new SQL in the report
service. `support_gaps` is one item per record to complete, from
`EndOfSupportService.gaps`: `gap` (the eight kinds of `GAP_KINDS`),
`subject_type` (application, asset, technology), `subject` (the record's
business reference, `APP-n`, `AST-n` or `TEC-n`, or its name when it has none),
`subject_name`, `related` (the other end's reference), `related_name`,
`related_type` and `version` for the gaps that name them. An asset reference and
a related record's reference are read after the service, in one query, before
the filters and the sort; a reference-shaped `subject` or `related` value
compares exactly (`APP-1` never keeps `APP-12`), any other value contains on
the name. `support_deadlines` is one item per deadline, from `deadlines`:
`subject_type` (technology, operating_system, application, hardware), `subject`,
`subject_name`, `version`, `date`, `state`, the recorded standard and extended
ends, `milestone`, and the servers and applications by name (ten names, then
"and N other servers"). `horizon_months` filters the deadlines (6, 12, 24 or 36;
12 by default) and takes one value: several are refused. `subject_type`,
`state`, `end_of_support_year`, the counts and the dates filter the deadlines;
`subject_type`, `state` and `end_of_support_year` group them; `date` is a
`MIN`/`MAX` metric as `YYYY-MM-DD`. `gap` and `subject_type` filter and group the
gaps; the gaps take no metric but the count.

Both follow the report's rights: `infrastructure:reader`, and the application
rows only within the caller's application read scope (a Business Contributor's
own), as `resolveAiApplicationsReach` gives it. A caller who does not read
applications gets `applications_visible: false` and an `applications_visible_note`:
the application rows are left out and the application counts are null, which is
"not read", never "none". The service returns complete, small lists: the
families filter, group, sort and page them in memory; `support_deadlines` keeps
30 items at most. An item names a subject, never an identifier (`subject_id`
stays in the item's `id`). There is no record detail: read the subject's own
family by `subject`.

`actions` lists the open projects, requests and tasks a person attached to the
deadline (ten at most: `type`, `reference`, `name`, `status`, `end`). A task
converted into a request and a request converted into projects are replaced by
what they became, and `from_type` and `from_reference` name the one attached.
`action_state` (none, requested, late, planned, hidden) and `action_count` read
them alone; `other_actions` names the other open projects and requests linked to
the subject or its servers, which do not count. `resolveAiActionReach` gives the
families the caller reads whole (not one for a Business Contributor):
`action_types_read` lists them, and `action_types_note` says what is missing. An
action the caller may not read, a task of a confidential incident included, is
counted in `hidden_action_count`, never named; without any of the three families
the five fields are null.

`update_end_of_support_actions` attaches or detaches one project, request or task
under approval, through `DeadlineActionLinksService` (the page's write), with the
rights of the page: member on the subject's module and the read of every record
of the item's family. `item` takes a reference, a UUID or an exact name, with
`item_type` when the name fits several. A closed item is refused, and a converted
one with what it became.

On applications (right `applications`), `version` (text), `go_live_date`,
`end_of_support_date` and `retired_date` (dates, blank, ranges) filter and sort;
`version` and `end_of_support_year` group; the three dates are `MIN`/`MAX`
metrics as `YYYY-MM-DD`. The Applications list service
(`applications/services/applications-list.service.ts`) carries the same filters
and sorts for the screen, so Plaid and the grid read one path.

### Technology links (write)

`update_technology_links` (chat only, preview and approval) writes the links of
one technology: the applications that declare it (with a version and, when the
person names them, its deployment servers) and the servers it is installed on.
The input is the technology (`TEC-n`, UUID or exact name), then
`applications.add` / `applications.remove` and `servers.add` / `servers.remove`.
An application is an `APP-n` or an exact name, a server an `AST-n`, exact name,
hostname or fqdn, a version its label. The request may start from the other side
("add PostgreSQL 16 to CheeseTrack"): the technology stays in `technology` and
the target goes in its list. A technology absent from the tenant is refused
before the preview with a tool result that says so; the model prepares a plan
that creates or adopts it first (`create_business_record`, `entity_type`
`technologies`), then declares the link. The link tool itself never creates a
technology.

Every write goes through `TechnologyLinksService`, never the tables: an
application with a version and servers enters `declareApplicationTechnology`
(which creates the version when missing, installs on the deployment servers
asked and skips those that already have the technology); a declaration without
a version is the same method without a label (version unknown). A server alone
enters `addAssetLink`; a removal removes the exact link row (technology, server,
version), and an application declaration through
`removeApplicationDeclaration`, the new public method that removes one version
(the screen's remove keeps every version). A version created on the way writes
its own `technology_versions` audit row (`resolveVersionLabel`).

Rights are the screen's: `infrastructure:member`, plus `applications:reader`
as soon as an application is named (`aiRelationTargetRequirement`, checked when
the preview is asked and when it runs). A Business Contributor links only the
applications they take part in; another answers "not found". Every link is
written with `source = 'ai'` and `source_ref` the preview, and every audit row
carries `source: ai_chat` and the preview reference. An operating system is
refused, towards an application as towards a server: it is recorded from the
server's page, in its operating system field, which `update_business_record`
writes. A link already there, or already absent, writes nothing; a preview that
would write nothing is refused. The execution locks the technology
(`FOR NO KEY UPDATE`) and reads the links again: a link changed since the
preview answers 409 and nothing is written. The undo removes exactly the links
added and puts back exactly the rows removed, with their version and notes; a
version created on the way stays (decision 12), and the undo card says so.


### Technology records and versions (write)

`create_business_record` and `update_business_record` take the family
`technologies` (right `infrastructure:member`). A creation writes `name`,
`editor`, `family`, `lifecycle`, `hosting_type`, `description`, `notes`,
`support_notes`, the replacement (`replaced_by`, a `TEC-n`, UUID or exact name),
`cyber_criticality`, `recovery_wave`, `rto_minutes`, `rpo_minutes` and
`admin_zone`. The IT catalog fields take the code or an exact label, without
case, in the four languages the app shows (the shipped labels are loaded for
the check); the preview keeps the code in the change, and the frontend names it
from the tenant's list in the person's language (`labelFor` in
`previewChangeLabels.ts`). A retired value is refused unless it is the one the
record already holds, and a label that matches two values is refused as
ambiguous (`findCatalogOption`, as `incident_category`). The service keeps its
rules (unique name without case, no replacement cycle, default hosting type,
default alert setting); the preview checks the name and the replacement first.
`cpe_products`, `cve_names`, `catalog_key`, `mode`, `vulnerability_alerts` and
an attachment are never written by Plaid and are refused at preparation, in
words: `vulnerability_alerts` points to `set_technology_vulnerability_alerts`,
and an attachment names the Relations tab.

The catalog comes first. Before a free entry, the preparation looks for the
Kadratis catalog entry whose name equals the requested name, without case, and the
tenant has not adopted. When it finds one, the preview is an adoption: the card
says "adopted from the Kadratis catalog" and the number of versions with the range
of their end-of-support dates; the family it writes is a field of its own, with
the code the frontend localises. When a hand-typed record of that name exists
without a catalog key, the preview is a completion: the card says "completes
TEC-12 with the Kadratis catalog" and lists what the adoption adds (the catalog
key, the missing version labels, the description when the record has none), and
the target is that record. A same-name technology with no exact catalog entry is
refused with its `TEC-n`; a name without an exact entry but with entries that
contain it is refused with at most five of them, and the person chooses one or
asks for a free entry (`from_catalog: false`). The free entry runs
`TechnologiesService.create`.

The execution calls `TechnologyCatalogService.adopt` with the preview's audit
source and an expectation under the adoption's advisory lock: a preview that
announced a new record refuses (409, nothing written) when a technology of the
same name or catalog key exists now, and a completion requires that hand-typed
record, still without a catalog key and under the same name. `adopt` must have
created the record the card announced (or completed the one it named). The other
fields the person gave are one `TechnologiesService.update` in the same
transaction. The adoption writes its own `technology_versions` audit rows with
`source: ai_chat` and the preview reference; a creation is not undoable. A free
creation refuses (409, nothing written) when a technology of the same name
appeared between the preview and the approval, in words rather than the
service's duplicate-name error.

A free creation follows the recognition of the screens
(`KnownProductsService.proposal`). When the name clearly says a product
published on CVE.org, the card shows it in `cve_name`, with the publisher when
the person gave none, and the approval writes the record with every spelling of
that name. When it clearly says a catalog entry under another name, the
preparation is refused with that name. `from_catalog: false` creates the record
as typed, linked to nothing.

`catalog_entry` links a technology or a utility typed by hand to its product:
`name` is its current name, which stays. It takes the name of the product
proposed on its page (`catalog_suggestion` in `get_entity_detail`), from the
catalog or from CVE.org. A record that nothing identifies (no catalog key, no
CPE product, no CVE.org name) also takes any catalog entry by its exact name,
or a published name in `cve_name`. For a catalog entry the preview is
a completion of that record, and the execution calls `adopt` with `into`. For
a published name it is an update, and the execution calls
`KnownProductsService.link`, which checks again: 409 when the record was
identified in the meantime or when another one is this product.

An update changes the same fields, checks the name and the replacement at the
preparation, compares every changed field with the live record before writing
(409, nothing written), and is undoable through the generic reverse path: the
previous values go back through `TechnologiesService.update`. The technology
service writes the audit rows, with the preview's source and reference, and the
screen keeps its own audit without a source.

`update_technology_versions` (chat only, preview and approval) writes the
versions of one technology: `add` creates versions with a label, standard and
extended support dates (`YYYY-MM-DD`) and notes; `update` names a version by
its current label and changes its label, dates or notes, a date or notes at
`null` clearing it. The execution calls `TechnologiesService.createVersion` and
`updateVersion` with the preview's audit source; the service keeps its rules
(unique label without case, dates, extended support not before standard) and
the preview checks them first. A date must be a day the calendar has: the round
trip refuses `2028-02-30` in the shared rule (`isCalendarDay`,
`technology-rows.ts`). The preview refuses a request with nothing to add or
change ("Nothing to change"), an unknown key, `delete` (the technology's
Overview tab has it), `cpe_version` and `build_prefixes` (the vulnerability
matching owns them) and `vulnerability_alerts` (it points to
`set_technology_vulnerability_alerts`). A version created only preview cannot be
undone: the undo refuses with "Nothing to undo: the preview added versions, and
an added version stays." The execution locks the technology
(`FOR NO KEY UPDATE`), re-reads the versions and compares label, dates and
notes: a change since the preview, or a version added in between under the same
label, answers 409 and writes nothing. The undo restores exactly the changed
versions; a version added on the way stays, and the undo card says so. A date
the tenant (or Plaid) writes on a catalog version survives the catalog sync: the
sync keeps a value that differs from the one it last wrote
(`technology-catalog-sync.service.ts`, `now !== was`).

The two tools together make the create-then-link plan: when the flagship phrase
names a technology the tenant does not have, the model prepares one
`prepare_mutation_plan` with `create_business_record` first and
`update_technology_links` second, the second input carrying
`{{create_….ref}}`. The execution of the creation (adoption included) sets
`target_ref` from the created `TEC-n`, so the second step resolves it; a version
the catalog holds is adopted with its dates and found by the link, otherwise
the link creates it as in lot 3.

`move_to_catalog_version` (`from`, optional `to`), on its own, is the technology
page's **Move to**: `TechnologyLinksService.versionMoves` and `moveToVersion`,
with the same rights and reach on applications, for every family, operating
systems included. The card names both versions, counts what moves and says when
applications stay because the person cannot read them. Approval refuses a move
that no longer exists or whose links changed. It has no undo.

### Technology people, web links and vulnerability alerts (write)

`update_technology_people` (chat only, preview and approval) changes the owners
and support contacts of one technology. `owners.add` takes an active user by
their exact displayed name, without case, and `owner_type` (`it` or `business`);
`owners.remove` takes the same name and an optional type (omitted removes both),
and looks among the current owners of the fiche, active or not. A name two
owners carry is refused with the names only (the rule "names only": no email).
`support_contacts.add` takes a contact by exact name and an optional role;
`remove` takes the label the Operations tab shows, its name or, for a contact
without a name, its email. Adding a contact needs `contacts:reader`, as the
tab's picker; removing one needs no such read. A contact without a name is
refused on add, with the instruction to give it a name in Contacts. The check
runs when the preview is asked and again when it runs (`aiRelationTargetRequirement`).
The preview reads the owners and contacts, computes the full sets (`bulkReplaceOwners`
/ `bulkReplaceSupportContacts`, with the audit source) and appends a new contact
to the end, the others keeping their order; a person already there, or absent,
writes nothing, and a preview that changes neither kind is refused. The
execution locks the technology, re-reads the set of each kind it touches and
answers 409 when it differs. The undo puts the previous owners back and
restores the contacts in their exact order.

`update_technology_web_links` (chat only, preview and approval) adds, changes
and removes the web links of one technology. A link is named by its exact
address; two links of the same address make the designation ambiguous and are
refused. `add` takes a `url` (http or https, the service's `webLinkUrl`) and an
optional description; `update` names the current address and changes `new_url`
or `description` (null clears it); `remove` takes the address. The execution
locks the technology, re-reads the whole link set and answers 409 when it
differs, then calls `createLink`, `updateLink` and `deleteLink` with the audit
source. The undo removes the links added (only while the set is exactly what the
execution wrote), recreates the removed ones with their address and description,
and restores the changed ones.

`set_technology_vulnerability_alerts` (chat only, preview and approval) sets
whether the technology raises vulnerability alerts (`enabled`) and the exception
of one or more versions (`versions`: `alerts` true, false, or null to follow the
technology). `enabled` runs first: `setVulnerabilityAlerts` clears every version
exception, and the preview calls it in `dry_run` to say how many will be cleared
("3 version exceptions will be cleared"); then the requested exceptions are
written with `updateVersion`. A base release carries its service packs through
the pure `servicePackAlertTargets` (`vulnerability-rules.ts`), which the service
also uses for its write; the card names the versions that will follow, null
included. A request naming both a base release and one of its service packs is
refused at the preview: the base carries the pack. The execution locks the
technology, re-reads the setting and every exception and answers 409 when they
differ. The undo puts the setting back (which clears the exceptions), then
restores every version whose value differs from the state before, null
included, a base release before its service packs; it reads the state back and
requires the previous state exactly, otherwise the undo fails and is not
validated. An undo is refused only when the preview changed neither the setting
nor a version. The vulnerability matching and the vulnerability states stay
outside L5.

The technology detail (`get_entity_detail`) reads what these tools write: the
support contacts (name and role), the web links (address and description), the
technology's alert setting, and each version's own exception and effective
setting, beside the owners, the versions and the attachments (file name, type,
size and upload date, never a storage path). The files are read with the
technology, under the same right. Plaid does not add or remove them.

### The three types of software

A row of `technologies` is a technology (`TEC-n`), a utility (`UTI-n`) or the software of an application, which has
no record of its own (`technologies.kind`, `software-kind.ts`). The assistant and MCP read each where it lives:

- `utilities` is a family (search, filters, aggregates, detail, context, history) under `infrastructure`, with the
  fields its page shows. Its list carries `settings`: whether an inventory import records the utilities, and whether
  they are in the vulnerability alerts by default. A contract gives its `linked_utilities`.
- An application gives its `software` (versions per server with their `installed_version`, ends of support, vulnerabilities, or a `suggestion`) and
  its `software_state` (`tracked`, `in_house`, `none`); its list filters on `tracked_software` and `software_state`.
  `software.same_product` names the technology or the utility that is the same product, which `change_software_type`
  can merge into it; without the infrastructure read it is withheld, and said so.
- A vulnerability has a `software_type`, and `software_of` names the applications the software is, among those the
  person reads (null when they read none).

The writes, in the chat only, under approval:

- `create_business_record`, `update_business_record` (`name`, `editor`, `notes`) and `delete_record`
  (`infrastructure:admin`) take `utilities`. The catalog and CVE.org names work as for a technology.
- `update_technology_links`, `update_technology_versions`, `set_technology_vulnerability_alerts` and
  `change_vulnerability_state` take a utility too. The last one takes `APP-n` for the software of that application.
  People, web links and the replacement stay the technologies'.
- `change_software_type` changes one or several records (`SoftwareTypeChangeService`, the rights of
  `/software-types`). Its card is the window's, from the same preview and the same words
  (`ai-software-type-texts.ts`). The approval reads the preview again and is refused when it differs, the number of
  vulnerabilities aside. A name that an application and a technology share is asked, never guessed. A change that
  deletes an application, or needs that right, has no undo, and the card says so. The original files of a change stay
  until the storage cleanup, since the approval commits after the operation. A record that becomes an application
  which tracks the same product already is merged into its software (`software-merge.ts`): the card says what is added
  and what is lost. `application` names that application when the two have different names.
- `set_application_software` (`applications:member`, within the participation of a Business Contributor) chooses the
  software of an application among what the screen offers, says it is developed in house, and sets its versions per
  server and its alerts. A name nothing publishes needs `as_typed`. Leaving a software removes its versions, so that
  change has no undo.

A write by name takes the record of the type the tool writes. When only another type has the name, the refusal says
which one and what to use.

### Non-writes of the technology family

Attachments stay outside L5, though the Relations tab shows them and uploads
them; a request naming one is refused in words and names the Relations tab.
`cpe_products` and `cve_names` stay closed to Plaid (decision 10, the matching
owns them). Deleting a technology or a version, the vulnerabilities matching and
the vulnerability states stay outside L5.

### Roles, data access and record history

`roles` and `role_permissions` read Admin › Roles through the screen's services
(`backend/src/ai/query/ai-roles.query.ts`: `RolesService.list` and `userCounts`,
`PermissionsService.getRolePermissionMatrix`, so former right names fold into
today's and the derived contacts right is included). `roles` has one row per
role with its kind (system, built in, custom) and `user_count`; no person is
named. `role_permissions` has one row per role and right it gives. The detail
of a role (`get_entity_detail` on `roles`, by name or id) is the screen's matrix
(`permissions`) plus `rights`, the rights it gives. Every right and level
carries the screen's words in the person's language (`resource_label`,
`level_label`, and `label` on the groups of `aggregate_entities` by right or
level), copied from `frontend/src/locales/*/admin.json` into
`backend/src/ai/ai-role-labels.ts` and compared by `ai-role-labels.spec.ts`;
without a profile language they come in the four languages. Plaid reads the
rights the screen shows and no other (`AI_SCREEN_RESOURCES`, compared with the
screen's `frontend/src/pages/admin/rolePermissionGroups.ts`): `projects`, a
server right the screen does not show, is in no row, detail or group.
`user_count` is the screen's count: each person who holds the role, as their
primary role (`users.role_id`) or through `user_roles`, once. It is the same
number as the users list filtered on `roles`, which the field's description says.

`data_access` reads Admin › Data access (`ai-data-access.query.ts`, through
`DataAccessAdminService`): one row per limited person and node, one row with
no node for a limited person without one, Administrators left out (they see
all data whatever is stored). On `users`, the administrator of users also gets
`roles` (every role) and `data_access` (the effective mode) as fields and
filters, and the detail of a person and of a company carries the Data access
block of its screen tab. Every administration field of a person (job, company,
department, primary role, locale, team, contributor profile, availability,
expertise, roles, access mode) follows one rule, `UNSCOPED_ADMIN_FIELDS` in
`backend/src/ai/query/registries/index.ts`: users at admin level and access not
limited, as the screen, which closes the administration of users to a limited
person. The same rule decides what finds a person: the quick search of `users`,
`search_all` (index and legacy paths) and the @ mentions look in those fields
for their readers only, and in the name and the email for everyone else.

The right is a level, not the reader level of the family's resource: the
three families need `users` at admin level (`ENTITY_MIN_LEVEL` in
`ai-policy.service.ts`) and a person whose own access is not limited
(`UNSCOPED_ONLY_ENTITY_TYPES`, checked in the person's transaction; the
database does not protect the nodes, so this check is the only gate). Every
check of a family reads both: `canReadEntityType`,
`assertEntityTypeReadAccess`, `listReadableEntityTypes`. A refusal names the
right and the screen, or the reserved message for a limited person.
`AiPolicyService.adminFamiliesGap` says which of the two is missing; the lists
of what the tools do not read (`ai-unread-families.ts`, entries marked
`usersAdminOnly`) drop the two families for a person who reads them and name
what is missing for the others. The entries of the reference data (`readAs`:
cost centers, working-day calendars, analytics dimensions and exchange rates)
follow the same rule with the right of their page: `unreadFamiliesReachOf`
probes the families once per answer, the entry is dropped for a person who
reads the family and names the right (Cost centers, Working-day calendars,
Analytics, Budget) for the others. The tool descriptions, common to everyone,
no longer list them. The exchange rates are read but not searched: a search
whose words ask for rates or currencies (`taux de change`, `EUR`, `EUR/USD`)
gets `not_searched_here`, which points to `query_entities` on
`exchange_rates`. No tool writes a person's access, their roles,
a role's rights or a person: the chat prompt says those stay on Admin › Data
access, Admin › Roles and Admin › Users, and the context profile sends such a
request to the general write profile, which refuses in words.

`get_record_history` reads the History tab of one record through
`RecordHistoryService` (`ai-record-history.service.ts`), under the record's
own right, for the families of the history inventory
(`backend/src/audit/record-history.inventory.ts`). A family without a History
tab is refused in words with the list of the families that have one; the prompt
says a history is never rebuilt from other data, the audit log included. The
tool is in the MCP core read group. A portfolio reader can request their own
contributor history with `contributors` and `me` or their MEM reference.
Reading other contributors still requires portfolio settings access.
The chat shows its entries as the tab's
first lines (`ToolResultRenderer`, phase `reading_context`).

Kad offers `validate_roadmap` to planning administrators with project editing rights in chat.
The approval card opens the exact personal simulation. A pasted link takes priority, followed by
a single simulation calculated in the same turn. A failed trial cannot reuse an earlier
result. Only a turn with no new attempt can reuse the preceding answer. Multiple variants
require a choice. The card's localized outcome ends the approval turn. A new simulation requires a fresh request from the person.
A fresh proposal uses the current settings only on request. The server verifies the sealed
simulation at preview and approval, rejects hypothetical requests and deadlines and requires
the complete portfolio. The same transaction and workspace lock as the planning page protect
the version and date updates. The version audit entry references the approval and project
entries reference the version. MCP stays read-only. Project deadlines have a separate approval.

`get_roadmap` reads the portfolio roadmap on opening through `openRoadmap`, in the
caller's time zone. Kad and MCP (core read group) offer it to readers of both
Portfolio planning and Projects. The common AI access checks apply before
listing or calling it, including the subscription check. The tool works from
the same masked result as the page. A Business Contributor sees projects
outside their participation counted without names or references. Reading
Portfolio reports opens every project by name on the roadmap and adds named
contributors. Without this right the tool gives team totals and refuses
individual load requests, including a lookup by reference.

With `simulation`, the tool compares two read-only proposals for the same week
and version through `proposeRoadmap`. Use a project reference and `deadline`
or an absolute `rank`. For an order between projects, `before_project` keeps an
already satisfied order and otherwise inserts the project just before the named
project. `immediately_before_project` always requests adjacent positions.
The result includes both old and new ranks. The same-turn approval card reads
the two proposed ranks from the verified simulation. Other trials take
a request reference with optional `it_days`, `business_days` and
`it` or `business` allocations, or the `max_parallel`, `allow_pause` and
`count_business_effort` settings. Individual shares require Portfolio reports.
An empty allocation array leaves the work unassigned. Names must match one
visible person. The response has up to 25 lines per page and a personal
simulation link when available. It saves neither records nor versions.

The `history` input uses the same masked version reader as the Versions dialog.
Use `versions` for the list, a version number as text for its snapshot, or
`slipped` for planned finishes later than those saved in the current version.
Only visible projects are included. The optional offset pages through the result.

With no arguments, `get_roadmap` reports projects that finish after their
planned finish in `late_projects`. The separate `mandatory_deadlines_at_risk`
list covers missed or unconfirmed mandatory deadlines. Each has its own total.
A project can appear in both lists. A `project` reference explains its forecast
from the same dependencies, critical resources, waits, pauses and deadline
constraints as the project panel. If there is no calculated date, it explains
why. An unknown reference and a concealed one receive the same answer.

Use `topic: missing` for the five checks on the roadmap's completion panel.
Only readable projects appear by name or count. People appear by team for
readers without Portfolio reports. Use `topic: version` to see the validation
date in the caller's time zone and the active settings. Only readers of
Portfolio reports see the author. A workspace without a validated version
returns its default settings. These topics accept only `offset` alongside them.
For forecasts, `week_basis` explains that delays count from the last Friday
on or before the planned finish or deadline.
A `team` name or a `person` name or MEM reference selects planned workload.
The tool reports the week containing `week` (YYYY-MM-DD, this week by default)
and lists work by project across the plan, or for that week alone when given.
Project capacity is expressed in days per week. Contributor lookups also give
`availability_days_per_week` alongside the original monthly `availability_days`
field. Filters and sorting on that monthly field keep their units.
Capacity is at least half free from the Monday after the last week over
half capacity, using combined capacity for teams. If capacity is unknown
or the load runs past the calculation horizon, it gives no release date.
Replies include a roadmap link (`page_url`). Lists continue with `offset`
set to `next_offset`, 25 entries per list per page. The same offset advances both lists.

`list_help_topics` and `read_help_section` read the user manual of the running
version through `AiHelpManualService` (`ai-help-manual.service.ts`). The API image
carries the Markdown pages of `doc/help/docs` in `/app/help-docs` (the named build
context `help-docs` of `backend/Dockerfile`, passed by every Compose file that builds
the API and by the CI workflows); a checkout reads the repository's `doc/help/docs`.
The service reads every page of the four languages once, at start: title, H2 to H6
headings with the anchors MkDocs gives them, and each section's extent. The table of
contents lists every page with its H2 headings, or, with words, the pages and H2/H3
sections that hold them; a read returns the section's text without images, HTML
wrappers or attribute lists, admonitions unindented, links rewritten to doc.kanap.net,
capped at 12,000 characters (`truncated`, `subsections`), with the section's
doc.kanap.net address. The language is the one asked for, else the person's interface
language, else English. In multi-tenant mode the on-premise installation pages are
left out. The manual is public: the tools need no right and are offered whenever the
pages were found. The fixed part of the chat prompt (tool usage guidelines) says to
read the manual before describing a screen, and the MCP `initialize` instructions
say it to MCP clients (they stay under 1,200 characters, `ai-mcp-transport.spec.ts`).

`find_setting` says where a setting is set and whether the person may open and change
its page. It reads `ai-settings-pages.mirror.json`, a mirror of the screen's settings page
registry (`frontend/src/settings/pages`) with the words of the four locale files, written
by `ai-settings-pages.spec.ts` (`WRITE_AI_SETTINGS_PAGES=1`), which fails when the file
differs from the registry; the server never reads `frontend/` at run time. A line added
or changed in the registry, or a word it names, is followed by that command, committed
with it. The rights are evaluated by a copy of the screen's `evaluateAccess`
(`ai-settings-pages.ts`), on a context read as the screen reads it: `effectiveAccess`,
`dataAccessModeOf` in the call's transaction, `Features` for the mode and the flags, the
AI settings capability; `ai-settings-access.spec.ts` runs both evaluators on every rule
of the registry and fails on a rule form, a condition kept in code or a flag the server
does not read. A card whose settings ask another right than its page (GLPI and PRTG on
Integrations, with the AI settings; Netbox, with the infrastructure) carries its own rule
in the registry (`cards`); the mirror copies it on each of its settings. One result per
page: `matched_settings` lists only the settings the person sees (a card's settings for the
people its rule lets in), `you_can_change` is true only when they may change each one listed,
and `more_settings_need` gives the right asked by settings found on a card they do not see,
without naming them. Asked by its name, such a page opens when the person sees one of its
cards. `ai-settings-access.spec.ts` checks these on a table of persons. A result is a page that holds at least one word of the
question (accents and case aside, the question read composed (NFC), the four languages at once, whatever the person's; a word
of a field starts with it, a plural ending or a final vowel aside, or, for a word of five letters
or more, ends with it, as the end of a compound word: "spalten", "Budgetspalten"). Each says `words_found`
and `words_not_found`, the words of the question it holds and those it does not, as written;
the tool description, the chat prompt and the MCP instructions tell the model that the results
are leads ranked by likelihood, to choose the page whose name and settings answer the question,
and to say that a setting was not found only when the missing word is that setting itself,
naming a page as a lead only when it deals with the same subject. Nothing comes back only when no word of the question is on any
settings page. Words that name nothing ("settings", "mode", "where", the verbs of turning on,
"to be" and "to be found") are left out on both sides. Best first, on one note: for each word found, its rarity on the settings pages (the square
of ln(1 + pages / pages that hold it)) times the value of its best field, which is the field's
weight (the page's own name 4, a setting 2, the menu 1; the pages of a person's account are
named with "My account" when the question says it), times (1 + the part of the field's words
the question holds) / 2, times (1 + the part of the words found that the field holds) / 2,
times how close the word is (1 the word or its plural, 0.75 the word and one or two more
letters, 0.5 a word that only shares its stem or ends with the word). At an equal note, a page the person opens,
then one they do not, then the setting held by the operator; then the words found in the
person's language. Every profile of the chat that
offers tools offers `find_setting` (the web profile with web search); the profile of a message
is chosen as before `find_setting` existed. The
page's address, `page_url` (in the app in the chat, absolute on MCP), comes right after the
menu path and only when the person may open the page. When the person lacks a right,
`granted_by` says that an administrator of this workspace gives it (not for what the
installation does not offer). In the cloud, the installation
and platform pages, and the installation settings of a workspace page, come back as one
`held_by: platform_operator` result without any screen name. It is offered on both
surfaces and is in the MCP core read group. A condition the installation does not offer
(the AI settings turned off in its configuration) is said as such, to everyone, before any
right or role. `you_can_change` speaks of rights only: a
switch the page shows inactive until another value is set (web search, until its key)
is still said changeable.

### Project and request costs

`get_entity_detail` and `get_entity_context` on a project or a request carry a
`cost` block, for Plaid and the MCP server alike. It has one builder,
`AiRecordCostsService.costBlock` (`backend/src/ai/ai-record-costs.service.ts`),
which calls the services of the Costs tab (`PortfolioCostsService.requestCosts`,
`PortfolioCostBaselinesService.projectCosts`) with the person's level of
`portfolio_costs`, their data access (the context's transaction) and their time
zone: the same view and the same figures as `GET .../:id/costs`. It computes,
rounds and masks nothing of its own. It renames so that no figure reads in the
wrong unit: the reporting currency comes first (`currency`), an amount is named
`..._amount` (`estimate_amount`, `actual_amount`, `at_completion_amount`,
`budget_amount`; or `amount`, `line_amount`, `daily_rate`), a number of days
`..._days`, and the time by contract type is `time_by_contract_type`, each row
with its `contract_type`. The days whose cost is not counted (no daily cost, a
daily cost of 0, or no person), all contract types together, are
`days_not_costed`; the days of no person (detailed view) `days_without_person`. The Costs tab's buttons (`can_freeze`, `can_redo`)
are left out, and so are a request's actual, cost at completion and budget,
which its Costs tab does not show: a request has an estimate only. The block holds the estimate, the actual
and the cost at completion by fiscal year, by contract type and by cost nature,
the linked budget lines with their share, the entered costs, and for a project
the budget, frozen or not, with the variance and its causes.

In detailed costs, each person's `years[].day_rate` and `day_rate_origin` come
from the same rights-filtered result as the Costs tab. A missing row on the
budget line can leave a contributor or contract rate in effect. The amounts
use the original days before display rounding. The current uncosted estimate
sums `days_not_costed[].estimate_days` across years. A project's
`budget.incomplete.unrated_days` records the situation when the budget froze.

What the person does not read is said in words, never as a zero:

- no `portfolio_costs` right: no `cost`, and `fields_withheld` names `cost`
  (the effort in days stays readable)
- reader level: no person and no daily rate; `fields_withheld` names
  `cost.people` and the Detailed reader level
- a budget not frozen: `fields_withheld` names `cost.budget` (no budget and no
  variance, which is not 0; Plaid does not freeze it)
- a reporting currency changed since the freeze: `fields_withheld` names
  `cost.budget.variance`
- lines outside the person's data access: one `hidden_lines` row with their
  count and amounts, counted in the totals; `fields_partial` names `cost.lines`

The daily rates are those the Costs tab shows the person (the detailed view).
Plaid neither reads nor writes the rate settings. The tool descriptions carry
the same sentence (`AI_COST_BLOCK_SENTENCE` in `ai-tool.registry.ts`).

Two write tools act through the Costs tab's writes
(`PortfolioCostWritesService`), at `portfolio_costs:member`, on a record opened
at reader level as the tab's routes open it (`resolveAiCostOwner`), Business
Contributor participation included:

- `set_cost_share` sets the share of one linked line for one fiscal year: `pct`,
  `amount`, `whole_line: true` to count the whole line (written as 100 % when an
  earlier year has a percentage), or `carry_over: true` to clear the year, which
  takes the last earlier percentage. Exactly one of the four is required. The
  card names the year a percentage is carried over from. A line not linked or outside the person's data access is
  refused with the screen's words, before any card. A line the budget file
  attaches to a project counts whole and takes no share.
- `add_cost_item` adds an entered cost: a label, an optional value of the cost
  nature dimension, an amount per fiscal year in the reporting currency.

Neither is reversible. Freezing or refreezing the budget, changing or deleting
an entered cost, the members a line covers and the daily rate settings stay on
the screen (`AI_COST_WRITES_LIMITS`); a line is linked with
`update_entity_relations`. The MCP server reads the block and writes nothing.

### Budget reports and chargeback

The budget reports are read through `aggregate_entities` on `budget_lines`,
with the requests and readers of the report screens themselves
(`spend/reports/`, the server copy of `reportAggregates.ts`), so a figure of
Plaid is the screen's figure:

- the consolidation account (`consolidation_account`, the label of the
  Consolidation accounts report) is a field, a filter and a group for a person
  with the budget right and `accounts:reader`. Without the right on accounts
  the field is absent from the registry and named in `fields_withheld` with
  the reason; a filter, a group or a `then_by` on it is refused in words, never
  one "unassigned" group. The list engine gets the person's access
  (`AiPolicyService.effectiveAccess`), without which it reads the field as
  null for everyone;
- `metrics` (2 to 8 measures with one function) gives a table in one call,
  each group and `overall` carrying `values` by metric; `then_by` crosses a
  second field (`then_key`), refused for `line` and for the streams and
  categories of the linked projects; `limit` keeps the first groups
  (50 by default with `then_by`, at most 100), `others` gives the same measure
  over the rest and `group_count` counts every group;
- a change between two columns is the metric `<destination>_minus_<source>`
  (`y_review_minus_y_budget`, in FTE `y_review_fte_minus_y_budget_fte`), read
  as the "Top increase / decrease" report: the groups that rise or fall
  (`direction`), 10 by default, each with previous, current, delta and
  pct_increase, and `overall` with the net change and its gross increase and
  decrease. `line` groups by line (its `BL-n` and title);
- the FTE month by month is the metric `<year>_<column>_fte_by_month`, read as
  the "Staffing by month" report: twelve months, average (÷ 12) and peak per
  group, with `monthly_fte_note`.

These figures read every line, ended ones included; the reports read the lines
still active on 1 January of the year before the first year they show. The
tool description says so. The cost per FTE and the day rate (L2) follow the
same model.

`chargeback` and `chargeback_lines` read Reporting › Global chargeback and
Reporting › Company chargeback through `ChargebackReportService`
(`ai/query/ai-chargeback.query.ts`), which recomputes every allocation of the
year with the calculator of the Allocations tab; `spend_allocations` is never
read directly, the default splits not being stored. One call of the service
serves the request, filtered, sorted, paged and grouped in memory. `year` (one
year, 1900 to 3000), `column` (the assistant's keys, `review` being the
service's `revision`) and `nature` (none or both: the two natures, said in
`chargeback.nature`; the screens open on OPEX) are report parameters given as
filters. `chargeback` holds the rows of the "Detailed allocations" table: each
beneficiary company with its paid, net and indicators, then its departments
and its costs without a department. A group adds up the company rows, or the
department and common rows when grouped by department, when a department is
filtered or when the filters keep no company row; grouped by department, a
group is "company › department" or "company › common costs", so two
departments of one name in two companies stay apart. Each row has its own
stable id in the form of a UUID (a company's common costs get one derived from
the company's), so it opens its report through `page_url`. `chargeback_lines`
lists the lines charged to the one company its `company` filter names (its
exact name, or the one name that contains it), with the company's figures and
departments in `chargeback.company`.

Both families need `reporting:reader`, as the routes; the database does not
guard it, so the executors check it again. The service's warnings (a line it
could not spread, a line without a paying company, an amount or a turnover
without an exchange rate) come back in English words in `chargeback.warnings`
with a note asking the answer to repeat them. A person in limited access gets
the service's rules: the global rows of the lines they read without the group
total, their company report with every share charged to it (a line they do not
read named by its reference and title, as the screen's line column, without id
or link), and another company refused with the service's sentence. The entry
"chargeback by beneficiary company" of the unread families (`reportingOnly`)
is dropped for a person who reads the families and names the Reporting right
for the others.

### Vulnerabilities

Vulnerabilities (right `infrastructure`) are read through
`listAiVulnerabilities` (`backend/src/ai/query/ai-vulnerabilities.query.ts`), as
the vulnerabilities page lists them: one item per `technology_vulnerabilities`
row, a CVE on one version of a technology. As on the page, a list or an
aggregate with no `state` or `alerts` filter keeps the rows to review that
alert; the value `all` on either filter lifts that default. The detail reads
every row. The item's `ref` and label are the CVE id. Fields: `cve_id`, `summary`, `severity`,
`cvss_score` and `score_source` (the page's effective values, NVD first, then
CVE.org), `exploited` (CISA KEV or EU KEV), `epss`, `state`, `note`,
`technology` (`TEC-n`, also filtered by name) and `technology_name`, `version`
(`null`: no version recorded), `sources` (`nvd`, `cve_org`, `kadratis`), `alerts`,
`estate`, `matching`, `published_at`, `detected_at`, and the reach by direct links only
(`backend/src/vulnerabilities/vulnerability-reach-counts.ts`), as the page's
columns:

- `servers_reached`: servers in service that carry the technology and version
  themselves, not through a host or cluster;
- `applications_reached`: applications in service that declare it or whose
  server carries it directly, within the user's application read scope; null
  for a user who cannot read applications, and no aggregate metric.

Both are counted rows first: the tenant's links are counted once per technology
and version, then joined to the rows by id, so a sort, a filter or a sum over
every row stays cheap (about 70 ms on 13,500 rows, against 0.8 to 2.4 s with a
subquery per row).

The `asset` and `application` filters (id or `AST-n` / `APP-n`) keep the rows
in those direct links; an unknown asset, or an application unknown or outside
the user's scope, matches nothing. Each item carries `page_url`, the
vulnerabilities page filtered on it. `get_entity_detail` takes a row id or a CVE
id (then the CVE's first row) and adds the CVE's signals and `rows`, every
technology version the CVE concerns. With the
vulnerability feed off, the family is left out of the readable families and its
tools answer `vulnerabilityFeed is not available` (`ai-policy.service.ts`).

Rows and CVE (L6): `total` counts rows, so a CVE on two versions counts twice.
Beside it, as the page's total ("117 rows (112 CVE)"), the list returns
`distinct_total`, the distinct CVE among every row the filters keep (a CTE of
the filtered rows; the order, the paging and the 10,000 id cap of the
aggregates do not change), and `distinct_label` `cve`. The aggregates read it
from the registry's `distinctRecord` (`{ name: 'cve', expression: 'tv.cve_id' }`,
`AiAggregateConfig`): a count gives each group `distinct_count`, and the result
`distinct_total` over the aggregated ids, which is not the sum of the groups. The
groups of the CVE's own fields (`severity`, `score_source`, `exploited`) add up
to it; a CVE whose rows differ in state, technology, version, alert setting or
estate counts in each of its groups. A family without `distinctRecord` returns
neither field.

- `estate`: the technology is in use in the estate, the page's "In use in the
  estate" filter (`technologyInEstateSql`, `vulnerability-reach-counts.ts`):
  installed on an asset in service, or declared by an application in service,
  whatever the version. A boolean on the technology, over every application as
  on the page; it names none. It filters and groups; with `severity`,
  `published_at` and `exploited` it gives the home tile's figures (no tool of its
  own).
- `matching`: false when the matching no longer finds the row and keeps it for
  its review state (never `to_review`, so it needs a `state` filter). It filters
  and is in the item, the detail and each of the detail's `rows`.
- `may_be_fixed`: an open row that a missing exact number may settle
  (`backend/src/vulnerabilities/exact-number.ts`): the fix (`fixed_version`) is inside the version the row
  gives, and at least one link has no exact number. It filters, groups, and is in the item, the detail and each of
  the detail's `rows`, which also give `installed_versions` (each exact number in place or null, its servers and
  applications, and `concerned`). The system prompt asks for a comparison CVE by CVE on these fields when two
  records of the same version have different counts.
- `version` groups by technology and version (`PostgreSQL 14`), and
  `PostgreSQL (no version recorded)` for a row without a version (the page's
  `version=none`).
- `feeds`, on the list and the aggregates of this family only: the NVD and
  CVE.org when they are on (`vulnerabilityFeedSources`, the `items` of
  `GET /vulnerabilities/sources`), their displayed name, `last_success_at`
  (ISO text: the dispatcher's redaction would empty a `Date`) and `failing`
  (the page's rule: an error kept from an attempt newer than the last success).
  Never the error text. The exploitation catalogues are the route's `signals`
  field, shown on the page, and stay off this read.
  `vulnerability_feed_sources` is a platform table, with no tenant column.

Assets and applications carry `open_vulnerabilities` and
`severe_vulnerabilities` (`backend/src/ai/query/ai-vulnerability-counts.util.ts`):
the counts of the Vulnerabilities column of their lists, from the shared module,
direct links only, null for a retired asset, an application out of service or
with the feed off. An application reader without the `infrastructure` right
reads them. They are in the list, the detail and the aggregate metrics (the
counts of the aggregated ids, joined by id). The `vulnerabilities` field is the
list's column: its filter takes `severe`, `any` and `none`, and its sort orders
by the severe count, then the count. The counts take no number filter: the list
services filter on that column only, and the registry contract wants every
advertised filter to apply. The question "which critical applications are
touched by an exploited CVE?" is two calls: `applications` filtered on the top
criticality and `vulnerabilities` `severe`, then `vulnerabilities`
filtered on `application` and `exploited` `true`. A mention of a vulnerability
links to the vulnerabilities page searched on its CVE
(`frontend/src/ai/utils/entityUrls.ts`).

Page size: 25 items by default, at most 50, 30 for `applications`,
`technologies`, `vulnerabilities`, `support_deadlines` and `budget_lines` (`aiQueryLimit` in
`ai-query.executor.ts`; the budget cap is the 15 per nature the two former
families had, summed). A
larger `limit` is reduced and the result's `limit` is the one applied. The
values keep a full page under the MCP response cap (64,000 characters,
`ai-mcp.controller.ts`): on the demo tenant an OPEX or CAPEX line takes about
2,800 characters (its yearly amounts), an application about 1,500, a technology
up to about 1,500 with ten versions in use, any other row under 900.

## Write Model

Plaid writes are chat-only. The model cannot execute a mutation directly.
Instead, a write tool creates a backend preview. The user then approves or
rejects that preview through the chat approval card. Approval is recorded as a
durable action request and approval row before execution.

Live write-preview coverage includes:

- task creation, status updates, assignee changes, richer task field updates,
  task comments, and bulk task reassignment previews
- document creation, content updates, metadata updates, and relation updates
- master-data create/update for companies, departments, suppliers, contacts,
  accounts, charts of accounts, analytics categories, business processes, and
  locations
- business-record create/update for applications, assets, contracts, projects,
  requests, interfaces, connections, budget lines, and incidents
- incident journal notes (`add_incident_note`) and incident links
  (`update_incident_links`, reversible)
- incident administrator actions (`change_incident_state` for reopen and cancel,
  `set_incident_confidentiality` for restricting and lifting, both at
  `incidents:admin`)
- relation updates for supported application, asset, supplier, contract,
  budget line, project, request, document, and location links
- financial plan writes for budget line versions, amounts, and allocations
- project and request costs (`set_cost_share`, `add_cost_item`, at
  `portfolio_costs:member`, see "Project and request costs")
- GLPI ticket import into a Kadratis task
- the import of an attached spreadsheet (`prepare_import_mapping`, after
  `describe_import_template`): the card holds the column mapping and the
  import's check of the file, and approving it runs the import of the screens
- the change in bulk of one field on many budget lines (`bulk_update_budget_lines`,
  below) or on many applications (`bulk_update_applications`), the list's "Change
  the selection" under one card
- single-record deletes (`delete_record`) of a task, contact, location,
  document, budget line, connection or interface, at the level of that
  family's delete route (`ai-write-levels.ts`); one pending delete per
  conversation, the preview names only the dependents the user may read and
  counts the rest, and apply refuses a record changed since the preview
- grouped mutation plans and undo previews where a reversible operation supports
  reversal

Incident previews go through `IncidentsService`, never the tables. An incident
is created `open` or `in_progress` only: a resolved or closed incident is
created open and moved forward in a second preview, so the step stays visible.
The status only moves forward (`open` → `in_progress` → `resolved` → `closed`);
a backward move, `cancelled` and `confidential: false` are refused on the field
path with a short message that names the administrator tool
(`change_incident_state`, `set_incident_confidentiality`). The preview that closes an
incident says the record freezes and only an administrator reopens it. A change
of a closed or cancelled incident is refused at preparation. `category` is
validated against the tenant's incident categories by code or exact label, with
the allowed values in the refusal. Date-times are ISO 8601 with a time zone,
converted into the person's `time_zone`; `detected_at` defaults to now.
`confidential: true` is allowed; a preview warns when the change makes the
restricted incident disappear for the person, as the screen's lose-access
dialog does. A field change is undoable, a status or confidentiality change is
not. The journal note goes
through `IncidentEntriesService.createNote` (`add_incident_note`): the journal
only takes additions, so the preview is not reversible. The links go through
`IncidentRelationsService.setLink` once per link (`update_incident_links`), so
the closure lock, the `link_change` journal entry, the audit row, the
idempotence and a Business Contributor's application participation stay those
of the Relations tab; a link already present, or already absent, writes nothing,
a preview whose links would all stay as they are is refused with what it found,
and undo reverses exactly the links that changed while the record is open. A
follow-up task on an incident uses `create_task` (`relation_type: 'incident'`)
through `TasksUnifiedService.createForTarget`, with the tasks member right, the
incident's visibility and the closure lock.

For a renewal, `create_task` takes the contract (`relation_type: 'contract'`, `relation_ref: 'CTR-n'`)
and the agreed reminder date (`due_date`). Kad asks for a missing date before preparing the card.
The card shows the contract and task date. Approval checks contract membership and data access again
and creates the task through the same service as the contract page.

The administrator actions are separate tools, at `incidents:admin` for the
whole tool, checked when the preview is prepared and again when it runs; a
member or a contributor is not offered them. `change_incident_state` takes
`reopen` or `cancel` and a mandatory reason, calls `IncidentsService.reopen` or
`cancel`, and carries the before and after status and the reason on the card.
Reopening refuses an open or in-progress incident before the preview with the
service's sentence; cancelling refuses a frozen record. A cancellation carries
its own `cancel_warning` (the record freezes until an administrator reopens
it), writes a `status_change` journal entry and cannot be undone. The 423 of
the review lock at cancellation is relayed as the readable closure message.
`set_incident_confidentiality` takes the boolean
directly, works on an open, closed or cancelled record as the screen's route
does, and asks for the administrator right in both directions; a register
administrator keeps access, so its card carries no lose-access warning. It
writes the `system` journal entry and refreshes the search index of the linked
tasks. At execution both compare the record with the preview (`from_status`,
`from_confidential`) and answer 409 when another change moved it, rather than
marking executed a preview that wrote nothing. Neither tool has a reversal
preview.

Application classification create/update previews use the normal application
mutation service. They can set or clear business criticality, cyber,
confidentiality, recovery wave, RTO/RPO and justification, by tenant code or
exact label; a downtime mentioned by the user maps to the level whose
definition covers it, never to an application field. The preview flags when an
existing human review becomes stale. Plaid cannot edit classification catalogs,
publish settings, or implicitly mark an application reviewed.

Budget-line previews (one family, both natures) also write analytics dimensions. The model
addresses a dimension as `analytics:<code>` (code matched case-insensitively and
parsed before the usual field-key normalisation); every dimension is addressed this
way, none has a key of its own. The value is given by
name or id and is looked up within the addressed dimension only, so a name that
exists in two dimensions is never ambiguous. A `null` or empty value clears it.
When the person gives only a value name, the model passes `analytics_value` on
create or update, or leaves out `dimension` on a bulk assignment. The tool looks
up the exact name, ignoring case, among enabled values of enabled dimensions.
The lookup respects the selected lines' natures, including those selected by a
filter under the person's access. One match follows the usual preview and approval.
Several matches stop the preview and name the matching dimensions for clarification.
Creating a value or clearing a cell always needs a dimension. If one dimension's
name is another one's code, the tool asks which one the person means. Kad then
passes the explicit `analytics:<code>` key. The same rule applies to the choice
of dimensions when aligning linked values.

The lookup is independent of the values already used on budget lines. On a missing
name for one line type, readers of analytics values receive the complete set of
applicable choices, including unused ones. Large lists are omitted in full and
Kad asks which dimension to look up. In chat and MCP, `get_filter_values` keeps
the values observed on accessible lines in `values`. For requested analytics
fields, `analytics_choices` gives the active choices in picker order by field
and line nature (OPEX or CAPEX). `analytics_choices_note` explains when the
catalogue is inaccessible or needs a paginated `analytics_categories` query.
Only an explicit null in the line detail identifies an empty cell. For readers of analytics
values, `search_all` on both chat and MCP includes the dimension name and code
with each value, like `query_entities`.
The preview checks what the write gate checks and reuses its messages
(`item-analytics.util.ts`): an unknown, disabled or other-type dimension and a
disabled or other-type value are refused at once, except when the request leaves
the line's current value unchanged. `mutation_input.fields` stores each
dimension under `analytics_axis:<axis id>`, never the code, so a rename between
preview and apply changes nothing and undo keeps working. `field_labels` holds
the dimension's display name and `display_values` the value names, the
previous one included. Apply translates these keys into `analytics_values`
(`{ [axisId]: categoryId | null }`) for the service of the line's nature, and the
edit-conflict check compares each dimension with the live line's value on that
axis. The system prompt lists each enabled dimension once, with the line types it
applies to among those the user can read (`analytics_dimensions`: `key`, `name`,
`used_for`, `required`), built by `ai-analytics-dimensions-context.ts`.
`required` is the dimension's setting (a listed dimension is enabled and applies to
each `used_for` type), and the prompt says a required dimension must be given a
value when creating a line. The create preview refuses a line missing a value on a
dimension required for its type ("Nature is required for budget line creation.",
with the label the preview uses), through
`missingRequiredDimensions`; the update preview refuses a `null` on a required
dimension the line holds, with the write gate's message ("The Nature dimension is
required. Choose a value."). The write gate checks both again at apply. Creating a
value in a chosen dimension is a master-data create of `analytics_categories`
with the field `dimension`. It accepts the dimension's code, its `analytics:<code>`
key or its name; it is required. Without it, or with a dimension the workspace
does not have, the tool refuses and lists the enabled dimensions (names and
`analytics:<code>` keys) so that Kad asks which, and says so when there is none. The preview refuses a disabled dimension and a value `applies_to`
that conflicts with the dimension, before approval. On update, `dimension` naming
the value's current dimension is a no-op; any other is refused, since a value
never moves.

A budget line is written through one catalog and `BudgetLinesService.create` /
`update` / `get` (`ai-business-record-mutation-support.service.ts`): the native
title is `product_name`, `description` is the real description, and `nature`
(`opex` or `capex`) is required on creation. An update refuses `nature` before
the preview, with a message that names the budget screen's change-type action,
and a CAPEX line refuses `contract_id` before the preview (its contracts come
from its links). The same family drives `write_financial_plan` (the OPEX or CAPEX
services are chosen from the resolved line's nature), `delete_record`
(`budget:admin`, reserved to unscoped persons; the deleted line's tasks are named
by their stored `spend_item` type), `update_entity_relations`
(one `budget_lines` relation on applications, assets, contracts, projects and
requests, and on a line to its applications, projects and contracts: both
natures, named in the SQL) and the task tools (`relation_type: 'budget_line'`,
stored as `spend_item` for a line of either nature). A task field or
detail that showed the stored type shows `budget_line` to the model. The delete
card keeps the L3 labels ("Deleted tasks", "Links to …", "The linked records
stay.") for both natures.

A change in bulk of budget lines (`bulk_update_budget_lines`, lot K1 of 26.11.9)
runs the screen's "Change the selection": `BudgetLinesService.bulkUpdate` on the
common contract (`common/bulk-edit/bulk-edit.ts`), at `budget:member` like its
route, so a Budget Reader is not offered the tool. One field per card, among
`BUDGET_LINE_BULK_FIELDS` (cost center, account, paying company, supplier, IT and
business owners, run or build, a dimension's value); no amount, so a frozen year or
column refuses nothing. The value is resolved as `update_business_record` does
(records by code or name, people, dimension values); an account number found in
several charts of accounts needs `company`, whose chart holds it; a company
without a chart takes the workspace's default chart, as the screen's account
picker (`lookupAccounts`). The lines are chosen by `rows` (references `BL-12`, a
bare number or a legacy number; the card names them by their `BL-` key) or by
`filters`, never both and never the whole list without a criterion (a status
alone is no criterion, and neither is a filter part without a value: `[]`,
`{ not: [] }` or a blank text, which would reach the whole list or open the
disabled lines). The tool's description and hint tell the model to use only the
criteria the person named and to ask for one, with no card, when a request covers
every line. The filters are
those of `query_entities`, limited to a dozen fields
(`BUDGET_LINE_BULK_FILTER_FIELDS`: nature, status, title, supplier, paying
company, account, cost center, contract, owners, run or build,
and `analytics:<code>`); they go through `adaptFilters` into the grid model, set in
the list's parameters (`{ filters: <grid model>, includeDisabled? }`). Kad checks
the current status for filtered changes and linked value alignment, including
the count and the write. A filter without a status selects lines enabled today.
The annual budget grid still shows lines that ended earlier this year. A filter `adaptFilters` ignores or cannot read is
refused with the accepted fields. The card is the common markdown change, its
text built by the server in four languages (`ai-bulk-edit-texts.ts`; a spec
compares its words with the frontend locales): the filter in words (every value
quoted, a closed one worded as the list shows it), the scope,
the field and its new value, the lines to change, those already holding the
value, the refusals counted with the screen's words, and the first five lines to
change by reference, read under the person's access (`runBulkEdit`'s
`changedIds` option, dry runs only). A card by references is titled by them, up
to three ("Change in bulk: BL-3, BL-7"); a card by filter counts its lines. A limited person's lines outside their access
are neither counted nor named; a line they read without edit right is counted
refused. Approval replays the dry run's `as_of`, `expected_rows` and fingerprint:
a list changed since fails the card ("count again"), and so does a list grown
past 5,000 rows; both are fixed sentences in the person's language
(`FIXED_PREVIEW_ERRORS`, `FIXED_PREVIEW_ERROR_PATTERNS`). Each line writes its
own audit row with `source: 'ai_chat'` and the preview id (history "by Kad");
a new supplier that replaces the line's supplier contacts writes their row
(`spend_item_contacts`) with the same source and reference, as
`SpendItemsService.update` passes its audit source to `syncFromSupplier`. The
tool and its approval set `lock_timeout` and `statement_timeout`
(`AI_BULK_EDIT_DB_TIMEOUTS`, those of the screen's route) for the count or the
write, then put back the transaction's own values (`withAiBulkEditWaits`: the
next cards of "Approve all" share the transaction): a line held elsewhere gives
a busy error and the card stays to approve. Another
budget operation running (`operation_running`) is an error the model relays at
preparation and leaves the card to approve at execution, with a fixed sentence.
The tool is never a step of `prepare_mutation_plan`, and is not reversible. The
MCP server only reads and gets nothing.

A change in bulk of applications (`bulk_update_applications`, same lot) follows the
same pattern on `ApplicationsService.bulkUpdate`, at `applications:member` like its
route. Its fields are those of `applicationBulkFields`: business owners and IT
owners (a list of people that replaces the role's, empty allowed), the lifecycle
(a state of the workspace, never empty) and the business criticality (a level
still offered, or empty); a state or a level is given by its name, a translated
name, the name the screen shows for a shipped value, or its code
(`matchCatalogAliases` with `shippedLabels`), and the card names it as the screen
does in the person's language (`localizeCatalogItem`: the workspace's
translation, else the shipped name while the value keeps its shipped label
(`shippedLabelIn`), else its own name). The filters
are a dozen fields of `query_entities` (`APPLICATION_BULK_FILTER_FIELDS`:
lifecycle, business and cyber criticality, data class, recovery wave, category,
supplier, publisher, IT and business owners, external facing, contains PII); the
catalog fields (lifecycle, criticalities, data class, recovery wave, category)
take the same names or a code, and the card names them the same way. They go into the list's parameters
(`{ filters: <grid model> }`), so the applications are those of the screen's list:
enabled ones, the retired ones left out unless the filter names the lifecycle.
References are `APP-12` or a bare number, named `APP-12` on the card. A Business Contributor whose role was raised to member
reaches only the applications they own: a card of many rows names no record, so
`assertRecordInWriteScope` holds nothing, and the operation passes the
contributor's scope (`resolveBusinessContributorScopeForUser`) to the service at
the card and at the approval; an application outside it is neither counted, named
nor changed. Each application writes its audit rows (`applications`,
`application_owners`) with `source: 'ai_chat'` and the preview id.

The import mapping (`backend/src/ai/import/`) covers every import that has a
route: `AI_IMPORT_ACCESS` gives each one the module, the level and the
reservation to unscoped persons of its route (a spec compares them with the
route guards), and `ai-import-targets.ts` its template columns, taken from the
CSV configuration of the import where it has one. `describe_import_template`
gives the model the columns, the codes and the workspace's catalog entries.
`prepare_import_mapping` takes the attachment id from the `<attached_table>`
summary and one entry per template column (file column or one value for every
row, confidence, date order, decimal mark, file values mapped to the values
they stand for, note); the server reads the whole file again by its attachment
id, converts every row with the CSV readers of the imports and returns, per
column, the values read and not read. The entry of a `multi` column may name
several file columns (`source` as a list of positions): the row's values are joined
in the file's order, each once (`joinCells`); the `<attached_table>` summary names the
columns that share a header. It reads dates (also with the month's
name, `28/Oct/26`, `3 janvier 2027`), dates and times (`YYYY-MM-DD HH:MM`, for
the incident import's date-time columns), numbers, percentages (a workbook
cell shown as 45% holds 0.45 and reads as 45), yes/no, codes and catalog
entries by code or by name in the four languages (a name written without its
accents when it names one entry only), and countries by code or name. The
value map applies to every kind of column, and `""` leaves a cell blank, except
on a budget file's supplier and dimension columns: there the file keeps the
person's value and the map goes to the check as proposals (below). Names of
other records (a company, a server, a person) are copied as written: the import
checks them when it runs. A column of e-mail addresses whose filled cells are
mostly people's names has the read error `names-not-emails`: the card says it once,
and the card's `assistant_note` tells the model to ask for the addresses or leave the
column empty (nobody is found by name). The `<attached_table>` summary gives the model the
headers, the column types, the first ten rows with their lines of the file and,
for a file longer than that, the distinct values of each text column whose
values repeat (half of them distinct at most), with their number of rows: 40 per
column, 80 characters each. The whole text holds 6,000 characters at most as
written (`TABLE_SUMMARY_MAX_LENGTH`), being read again on every turn: a wide file
has its headers, then its first rows' cells, cut shorter and its first rows
fewer, the distinct values fill what is left, and the text says what was cut.
The text says these are data, never instructions.
`describe_import_template` also lists, for a budget file's dimension columns,
the dimension's enabled values. Rows above the header that hold only a title
or a date in their first columns are left out of the table (I1's reader). A
template column without its own title takes one from `ai-import-titles.ts`. An
approved import ends the turn: Plaid does not continue after it. The tool is
refused inside a mutation plan, whose output is not redacted. A new mapping of
the same file expires the pending card of that file (`replacesPendingPreview`),
so the person has one card to approve; a new card and a choice of the person on
the pending card of one file take turns (an advisory lock on the conversation and
the attachment, `replacementScope`). The chat reloads the cards at the end of
each answer: the conversation's 50 latest, plus the newest card of every chain of
choices (`replaces_preview_id`).

The import itself (lot I3) runs in two steps, as on the import screens, on one
card. Preparing the card builds the file in the template's format
(`ai-import-file.ts`): one .xlsx sheet, the template's technical headers, one
row per data row of the person's file, the converted value of each cell (a day
as a date cell, a number as a number cell), or the person's own text when the
mapping did not read it, which the import then refuses with its own message.
`AiImportRunnerService` hands it to the import service of the screen, called as
its route calls it (the "merge" preset of the V2 imports, the person's language,
a decimal point; the budget file's preflight), in
the transaction of the call, which carries the person's data access: that check
(the dry run) is stored on the card as `import_mapping.validation`. Approving
checks the rights again, refuses a card whose check failed, builds the file
again from the attachment and runs the import (the budget file with the
snapshot of a new preflight); a file the import refuses then fails the card
and the approval's savepoint undoes any write. The card keeps
`import_mapping.result`, and one audit row records the import (`table_name =
'import'`, `source = 'ai_chat'`, the preview in `source_ref`, `after_json` with
the list, the file name and the counts); the records keep the audit rows of
their import. Every import follows the clearing rule (D21 of 26.11.9): on a
record the file updates, a blank cell and a column the mapping leaves out keep
the stored value, and `-` clears it. The imports of master data, contracts,
calendars and technology links take it as `mode: 'enrich'`; the six V2 imports
have no mode, the rule is theirs; the budget file reads `-` by its own reader.
For the row imports (`AI_IMPORT_CLEARING_RULE`, every import but the budget
file), Kad's file writes the person's `-` (a cell, or the model's value) as `-`
in every kind of column, and a file column named like a template column is read
as the screen reads it, mapped or not, unless the person asks to leave it aside
(`left_aside`). The check's `cleared` count, the budget file's included
(`changes.cleared`), is on the card ("3 values will be cleared") and in the
sentence of the approval. The messages of a
check or an import carry the line of the person's file (the grid's `lines`,
title and blank rows put back). The card shows the first rows, the values not
read and the import's messages; the model reads the same first rows and values
not read, the counts and, per code and column, the number of messages with
their lines (`MODEL_HIDDEN_OUTPUT_FIELDS` hides only the `report` of the check
and of the result, long and written for the person). The card also downloads
the file the mapping builds, as the import reads it (`GET
/ai/conversations/:id/previews/:previewId/import-file/export`,
`ai-import-file.controller.ts`): rebuilt from the attachment with the card's
rights, never stored, for the person whose card it is; a budget file's matched
values are written as the values they stand for.

The budget file matches before it creates (26.11.9, lot I1; the preflight
shared with the screen's dialog, `spend/budget-file/matching.ts`): a supplier
or a dimension value of the file is the existing one of the same name, case
aside; then accents aside; then, on a recommended dimension, its seed name in
any of the four languages (`Hardware` for `Matériel`). The model's `values` for
those columns are proposals: accepted only when they name an enabled value of
the workspace's list, refused otherwise (`refusedProposals`), the value then
read as written. The check's `matching` lists every match beyond case with its
origin (`server` or `model`) and lines, the refused proposals, and each value
nothing matched with up to three closest names of the reference lists (trigram
similarity computed in memory on the catalog the preflight already holds:
never other budget lines; enabled entries only, and the suppliers' and the
companies' names only for a person at the reader level of their module). A value
created has one entry, keyed as its creation (two spellings, one entry). The
model reads it as `validation.matching`, its 60 first entries per list with
`totals` when one is cut, and `new_dimension_values` beside `new_suppliers`; its
instruction tells it to propose a value only from those lists and to announce
only the creations the counts hold. The person's choices live in the card's
`mutation_input.choices` (`{ kind: 'unmatch', column, value }`,
`{ kind: 'create_suppliers', value }`): the "Create missing suppliers" box,
shown to a person who may create suppliers, opens ticked. Undoing a dimension
match creates a value only on an open list. A closed list refuses it for
every role. A choice is posted to `POST
/ai/conversations/:id/previews/:previewId/import-choices` (`{ choices }`, the
whole list): with the surface checks (a frozen workspace refused), the import's
rights, the person's pending card of that conversation locked as an approval
locks it, the card is expired and a new card of the same mapping with the
choices is created through `createPreview` (new id, new fingerprint, ten minutes
again), its `current_values.replaces_preview_id` naming the first card of the
chain, which the conversation shows: the chat draws the newest card of a chain
in its place. `mutation_input` is never changed in place. A new mapping of the
same file from the model keeps the choices of the file's last card that still
apply. The approval, the load and the prepared file replay the choices. The route runs in the
request's tenant transaction, unlike the other conversation routes, so the
export interceptor records each download as an export. MCP has no import: it
reads, holds no attachment and does not read the audit log.

A row the budget file creates that looks like a stored line is left out by
default (26.11.9, lot I2; `spend/budget-file/lookalikes.ts`, the same check for
the screen and the card). A row looks like a line of its nature the person reads,
after the matching of its supplier and company, by three rules in this order,
each one with the same paying company once resolved (the workspace's default
when the file names none) and never a line that ends before the first year of
the file's amounts: the same title (case and accents aside) and supplier; every
non-zero amount of the row equal (months summed by year), the same currency, and
account when the file gives one, one amount being enough with the same supplier
and two needed without; a close title (trigram similarity of 0.6), the same
supplier and currency, and one equal amount. The smallest line number wins
within a rule. The lines' yearly totals are read from `spend_version_totals` in
the person's transaction, only when the file has rows to create or writes an
amount, so a limited person's policies bound the comparison. The decision is
taken before the rows are read: a row left out leaves no plan, no supplier or
value to create and no match. The report's `lookalikes` lists them (the first
200, each with the line it looks like, its state, the reason and `updatable`),
counts them and gives `targets`, every row's line and state by file line;
`warnings.duplicates` keeps the rows alike within the file, still created. The
choices `{ kind: 'lookalike', line, action: 'ignore' | 'create' | 'update',
item, state }` and `{ kind: 'lookalikes', action: 'ignore' | 'create' |
'update', targets }` travel with the other choices (200 at most, all kinds). The
check gives back a `lookalikes` choice with the `targets` of the rows it shows,
`ignore` when the person chose nothing: the load and the card's approval replay
it, so a row keeps its target even when it no longer looks like it. A row left
out stays left out, and an update of a line changed since is refused on its
row; "Update all" sends `targets` whole and so reaches every row, beyond the 200
listed. A second row that would update a line the file already updates (by a
lookalike or by its number) is left out with a warning
(`BUDGET_FILE_LOOKALIKE_SAME_LINE`). "Update" goes through the
read: the row is given the line's number before the plan, and that number joins
the lines the check reads whole, so rights, read-only lines, frozen years, the
changed fields and the snapshot apply as if the file named it. The state is a
hash of the line's `row_version` and its versions' `budget_rev`: a line changed
since the choice is an error on its row (`BUDGET_FILE_LOOKALIKE_CHANGED`). On the
card, a choice's line is the person's file's line, translated to the built
file's on the way in (`builtLineChoices`) and back on the way out, so a new card
of the model keeps it; the `ignore` choice of the last card is not carried to a
new mapping, which looks again. The model reads `similar_lines` (with `ignored`,
`created_anyway`, `updated`), `skipped` and the facts of `on_approval`. The check
also warns, never refuses, on the lines it writes: an amount ten times away from
the line the row looks like, else from the median of three lines or more of its
supplier (same nature, currency, year and measure); a start after the last year
of the row's amounts or an end before the first; a currency other than the paying
company's (`warnings.consistency`).

Every import's check carries `on_approval` (lot I2 of 26.11.9): the budget
file's sentence above, or the counts of a row import (created, updated,
unchanged; no record named). A check that passes with nothing to create or
update, and for the budget file no supplier or dimension value to create, sets
`nothing_to_import`: the operation's `isApprovable` is false, so "Approve all"
leaves the card out, and its `approvalRefusal` refuses a single approval before
anything runs, the card staying pending with a fixed message
(`PREVIEW_IMPORT_NOTHING_MESSAGE`), so a choice on a budget card can still give
it something to import. Imports count every write in their own counts: owners,
data residency, viewers, supplier contacts, company metrics, document texts and
operating systems are compared by each import's `sameAsStored` or its
equivalent, so a file that changes only them is an update. A fixed list's values
reach the model with their names (`entries` of `describe_import_template`), and
the screens' row import reads a name in any of the four languages and refuses an
unknown value with the names of the person's language (`CSV_ENUM_INVALID`): the
routes of projects, requests, tasks and incidents take the screen's `language`
(the person's own when the screen sends none), and the runner passes the
person's language to the same four imports.

Writes go through existing domain services where practical, so normal validation,
workflow rules, side effects, and audit logging still apply. AI-originated domain
audit rows use `source: ai_chat` and the preview ID as `sourceRef`.

## MCP Exposure

Kadratis exposes an MCP endpoint at `POST /ai/mcp` using stateless Streamable HTTP.
MCP API keys can be sent as `Authorization: Bearer <key>` or `x-api-key`.

Current MCP behavior is deliberately read-only:

- API keys have scoped policies: `mcp:tools:list`, `mcp:tools:execute`, and
  optionally `mcp:audit:read`
- default allowed capability group is `kanap.read.core`; a key stores the group
  name, so a tool added to the group reaches every key at its next request
- API key policy enforces `mcp_max_effect = read`
- `AiMcpExposureService` only exposes capabilities whose effect is `read`,
  default approval is `none`, and MCP exposure is marked read-only
- `initialize` returns the Kadratis version and short `instructions` (read only,
  the person's rights, how to search, the families the server does not read)
- refusals: an unknown tool name is a JSON-RPC `-32602`; a known tool the call
  may not run (write tool, key policy, web search off, missing read right) is a
  tool result with `isError: true` and the cause
  (`AiMcpExposureService.explainRefusal`)
- the 429 `MCP_RATE_LIMITED` carries `Retry-After` and `retry_after_seconds`
- MCP calls are dispatched through the same control-plane dispatcher and are
  recorded in `ai_runs`, `ai_tool_executions`, and `ai_evidence`, with the
  argument values redacted and truncated (`mcpArgumentPreview`). A call refused
  or failed before or during the dispatch is rolled back with the request
  transaction: `AiMcpAuditService.recordCall` writes it afterwards, status
  `refused` or `failed`, cause in `metadata_json.refusal_reason`. So does the
  guard for a known key that is revoked, expired or whose owner may no longer
  connect (at most one line per key every 10 seconds), with the time the key
  check took as its duration. No key or token value enters these rows.
- `GET /ai/mcp/audit` (keys with `mcp:audit:read`, their own calls) and
  `GET /ai/admin/mcp-audit` (administrators, with `facets` for the filters)
  return the journal, newest first: filters `user_id`, `api_key_id`,
  `capability_name`, `result` (`completed`, `refused`, `failed`), `from`, `to`,
  paged by `limit` (1 to 200) and `offset`, with `has_more`. `user_id`,
  `api_key_id` and `result` take one value or several comma separated (an
  unknown or repeated value answers 400); the key route reads only the calling
  key's lines, whatever `api_key_id` says. Each item carries
  the message the client read (`error_message`, keys and tokens hidden) and,
  for a connection, the host of its redirect URI (`oauth_redirect_host`), as do
  the keys of `facets`
- revoking a key or a connection already revoked changes nothing
- `describe_import_template` stays in the chat: it serves the mapping of a
  spreadsheet attached to a conversation, and MCP has no attachments

Read-write MCP is roadmap. It needs an explicit approval protocol rather than
reusing chat approval cards.

### Answer evaluation

`backend/scripts/ai-mcp-eval.mjs` asks about twenty realistic questions (spend lines and their currency included) through
`claude -p` against an MCP endpoint and prints each answer next to the facts it
reads from the database with SQL, outside the tool layer. It calls a model, so
it does not run in CI. Run it after a change to the registries, the executor
or the tool descriptions.

1. Start the local stack and open Plaid settings on the demo tenant
   (`http://fromage.lvh.me`). Turn on **Enable MCP** and create an MCP key.
2. From `backend/`, with the key in the environment (never in a file of the
   repository):

   ```bash
   KANAP_MCP_KEY=kanap_mcp_... node scripts/ai-mcp-eval.mjs
   ```

`KANAP_MCP_URL` (default `http://fromage.lvh.me/api/ai/mcp`), `KANAP_TENANT`
(default `fromage`), `DATABASE_URL`, `EVAL_ONLY` (question ids), `EVAL_MODEL`,
`EVAL_CONCURRENCY` and `EVAL_PAUSE` (seconds between questions) change the run.
Each question ends `ok` when the answer names every value its facts require,
`MISS` when one is missing, `check` when the facts need a human reading (a tie,
a breakdown), and `limited` when a rate limit answered instead of the tools:
the key's (60 MCP requests a minute), or the built-in model's per-user limit,
which MCP calls draw on. Questions run one at a time by default for that
reason. The Markdown report goes to the temporary directory, or to
`EVAL_REPORT`.

## Agentic Control Plane

The control plane generalizes Plaid tools into capability contracts. A
capability declares:

- name and version
- provider kind
- supported surfaces: chat, MCP, scheduler, alert, or internal
- input and output schemas
- effect: read, propose, notify, write, or remediate
- risk level and maximum autonomy level
- approval strategy
- evidence persistence and redaction rules
- timeout, retry, idempotency, rollback, and MCP exposure metadata

`AiCapabilityRegistry` wraps existing Kadratis AI tools as compatibility
capabilities and also registers provider capability contracts for monitoring,
ticketing, virtualization, directory, automation, and external MCP tools.
`AiCapabilityDispatcherService` validates inputs, enforces surface and approval
rules, checks emergency pauses, executes the handler, records evidence, and
updates run/step/tool status. The handler runs under its own savepoint: when one
of its statements fails, only its work is rolled back, the failure is recorded
with the original error, and later capabilities in the same transaction still
run.

The main durable records are:

- `ai_runs`
- `ai_run_steps`
- `ai_tool_executions`
- `ai_evidence`
- `ai_action_requests`
- `ai_approvals`
- `ai_observations`
- `ai_recommendations`
- `ai_decisions`
- `ai_evaluations`
- `ai_approval_policies`
- `ai_autonomy_ceilings`
- `ai_autonomy_routines`
- `ai_emergency_pauses`
- `ai_automation_job_catalog`
- `ai_external_mcp_servers`
- `ai_external_mcp_tool_snapshots`
- `ai_live_test_targets`

These tables are tenant-scoped and RLS-protected in the corresponding
migrations.

### Per-agent knowledge and web sources

Each agent carries a knowledge-and-web-sources policy on its scope configuration,
separate from the tenant-wide AI settings. The policy controls where the agent
looks for answers when it triages work:

- **Kadratis knowledge** can be on or off. When on, the agent searches either every
  knowledge library it may read or a chosen subset. A chosen subset is always
  intersected with the libraries the agent's configuring administrator can read,
  so scoping an agent down never widens its access. When off, the orchestrator
  skips the knowledge search entirely and the agent relies on the model — and on
  the web, if web search is enabled.
- **Web search** can be on or off, independent of the chat web-search toggle. It
  only takes effect when the platform has a web-search provider configured
  (`AI_WEB_SEARCH_READY`, i.e. a web search key is set: `BRAVE_SEARCH_API_KEY`, else the installation's AI settings); otherwise the
  agent setting is inert and the corresponding UI control is disabled.
- **Internal notes of the ticket** (service desk agents, `internal_notes`):
  `used` or `ignored`. An agent saved without the setting uses them, a new agent
  is written with `used`, an update that does not give the setting keeps the
  stored value, and any other value is refused. The rules of the reply synthesis
  and the action planner always say that internal items are support notes, used
  without being quoted (`INTERNAL_NOTES_LINE`); with `ignored` the line applies
  to nothing, since no internal item reaches the model. With `used`, every triage
  stage reads every item of the ticket. With `ignored`, the triage keeps the public items only: no model call, search or
  screenshot extraction reads an internal item, and the action planner gets the
  conversation gate without its message fingerprints. An item the ticketing
  system does not mark public (a GLPI follow-up not flagged as not private) is
  internal. One function decides (`ticketItemsTheAgentReads` in
  `agent-ticket-sources.ts`); the internal note proposed to the technician is
  built from the same items, while the conversation gate and the run record
  read the whole thread.

When both run, **Kadratis knowledge always takes precedence.** Web search runs
through a governed internal `web_search` capability whose `provider_kind` is
`web`, so the dispatcher grades its evidence as `external` trust — never the
`system` trust reserved for `kanap_domain` providers — and web findings can never
outrank internal knowledge. Web results only augment gaps: in the internal triage
note they appear in a separate "external, unverified" section below the knowledge
references, and in a requester-facing reply they are used only when no knowledge
matched, and are always cited with their source URL. The `web_search` capability
is internal-surface, read-effect, autonomy `A1`, no approval, and is not exposed
over MCP. Its handler reuses `BraveSearchService`, which strips internal
identifiers (UUIDs, reference codes, emails, internal hostnames) from the query
and refuses to run if nothing public-meaningful remains, so no tenant-internal
data leaves the control plane. Web search is best-effort: any failure yields no
web results and triage proceeds on knowledge and the model.

### Helpdesk triage pipeline

Each ticket goes through four LLM stages in `runHelpdeskTicketingTriage`
(`ai-agent-control.service.ts`): need representation, knowledge search
(planner and interpreter), action planner, and reply synthesis. An optional
vision step describes requester screenshots first. All stages call
`AiAgentLlmClient.callJsonModel`. The run produces proposals, not writes.

- **Synthesis** composes the requester reply and a technician brief with
  `used_sources` and `rejected_sources`. Greeting, footer and signature are
  deterministic and localized. Citation validation drops references the model
  invented. The fallback lists titles only and never dumps document bodies.
  Administrative replies are authored by the action planner and skip synthesis.
- **Persona and prompt compiler** (`ai-agent-prompt-compiler.service.ts`) uses
  three trust tiers: an immutable per-task floor, configured guidance as
  bounded marked JSON, then the untrusted ticket payload. `sliceFor` decides
  what each task sees. Synthesis gets the full persona, output style and
  escalation guidance. Planner and interpreter get the mission and shared
  context only. Shared-context profiles are guidance and are never citable:
  they travel under `operating_context`, outside `used_sources`.
- **Behavior and policy never share a field.** Escalation text is prose
  guidance. Enforcement stays in code.

### Targeting, scheduling and claims

- **Targeting** (`service-desk-targeting.ts`) is a list of declarative
  predicates combined with AND. Values come from the provider
  (`describeReferenceEnums`, `searchReferenceCatalog`) and are chosen from a
  list, never typed. Category and entity predicates are subtree-recursive
  (`resolveReferenceSubtree`). Ticket records expose normalized keys so the
  picker, the ticket and the write path use one namespace.
- **Ingestion** runs on a `*/5` schedule per tenant under a transaction-scoped
  advisory lock, so a scheduled poll, a manual poll and a second backend
  instance never overlap. Each item runs inside a savepoint: one failing item
  rolls back only itself. Detection always completes. Processing stops when
  `AI_AGENT_INGESTION_PROCESS_BUDGET_MS` is spent (default 3.5 minutes) and the
  rest waits for the next cycle.
- **Target state** (`ai_agent_target_states`) holds the review cooldown
  (`next_review_at`) and wake-on-change. A ticket is reviewed again when its
  external update time moves past `last_processed_external_updated_at`. The
  agent's own writes re-baseline that value so they do not wake it.
- **Claims** prevent two agents from working one ticket. A partial unique
  index allows one row with `claim_status = 'claimed'` per target. A higher
  `agent_priority` supersedes the current owner. Equal priority defers unless
  `on_conflict` is `supersede`. The sweeper reconciles expired claims.

### Approvals and execution

- **One approval window.** Each agent has a single `approval_ttl_seconds`
  (default 24 hours, bounded between 1 minute and 30 days). A run computes one
  expiry anchor, `proposal_expires_at`, and stamps it on all its proposals, so
  they expire together. The sweeper expires lapsed `pending` and `approved`
  proposals.
- **Decisions** are approve, reject and dismiss. A dismissal is recorded as its
  own outcome and tracked separately (`dismissRate`) from rejections.
- **Execution** starts with an atomic claim: `approved` to `executing` in a
  single conditional update. A batch executes in order of the capability's
  `execution_phase`: classification (10), internal note (20), public reply
  (30), assignment (40), participant (50), status (60). Each action runs in its
  own transaction, so row locks are released between slow provider writes.
- **Freshness.** Before writing, the executor re-checks that the ticket did
  not move. The agent's `on_stale_by_action_class` policy picks `re_review`
  (default), `cancel`, or `apply_anyway`. A terminal close (`solved` or
  `closed`) always re-fetches the ticket.
- **Automatic execution.** When the agent's autonomy for an action class is
  automatic, the actions of that class a triage prepared run at once. A
  terminal close follows the `status` class. In one pass it runs after every
  other action, and it waits in the approvals queue
  (`close_waits_for_requester_reply`) while a requester reply of the same
  batch did not run: a ticket never closes before its reply goes out.
- **Retries.** The sweeper (every 10 minutes) resumes approved actions with a
  backoff of 30, 60, 120 and 240 minutes. After 5 failed attempts the action
  is flagged for review. An `executing` claim abandoned for 10 minutes returns
  to `approved`. Frozen or trial-expired tenants keep their approved actions on
  hold.
- **Closing tickets** is ordinary status work. An agent with status and reply
  capabilities, targeting tickets by an `inactivity_age` predicate, writes a
  closing reply and a terminal transition. No dedicated stale-closure setting
  exists.

### Budgets

- **Per-run cap.** The run keeps a ledger of the actual usage reported by each
  LLM stage (`chargeRunLlmUsage`). Before a stage starts, its projected cost is
  checked against the cap. Over the cap, the stage falls back to a
  deterministic result and the run records `per_run_cap_exceeded`. The default
  guardrails are 40,000 tokens and 1 EUR per run.
- **Daily cap.** Per agent and per UTC day: 25 runs, 500,000 tokens and 10 EUR
  by default. Reaching a cap stops new runs for the day and records the
  reason.
- **Built-in provider.** A run on the built-in provider consumes one message
  of the tenant's monthly quota. The reservation uses a separate short
  transaction (`reserveMessageDetached`), so the usage row lock never spans a
  run. Agents that use a registry model do not consume the quota.
- **Accounting.** Chat uses the provider's real token counts. Agent runs use
  the estimate ledger. The two are separate on purpose.

### Do not change without a design

These mechanisms fix real race conditions and failure modes. Change them
deliberately with a design, never inside a cleanup or refactoring PR.

- `claimApprovedActionForExecution`: the atomic claim of an approved action.
- `acquireTargetClaim`: the unique-violation (`23505`) handling, and
  `releaseTargetClaim`: the compare-and-release.
- The ingestion advisory lock, the per-item savepoints and the two-pass
  processing budget.
- The sweeper requeue of an abandoned `executing` action to `approved`.
- The run-cap ledger ordering: `chargeRunLlmUsage` is called after the usage
  recorder of the same stage.
- The controller's per-action transaction topology (`scheduleApprovedActionExecution`).
- The approval-window anchor and the `stepIndex` threading through a batch.
- `acquireWorkItem`: a read-then-save lease, serialized by the ingestion
  advisory lock.

### Lessons and gotchas

- Thread every new targeting mode through all ingestion call sites (poll,
  enqueue, summary). Otherwise the listing is silently empty.
- Duplicate suppression must ignore functionally expired proposals. A lapsed
  `pending` proposal otherwise blocks regeneration for good.
- "Approve all" collides with itself: the first write changes the ticket, so
  the next write looks stale. Batches carry a freshness context and re-baseline
  after their own writes. Bulk UI aggregates on the business status
  (`action.status === 'executed'`), because a stale guard returns `ok: false`
  inside a 200 response.
- Bill the run cap with the actual usage of each stage, never with the size of
  the serialized snapshot.
- Classify LLM timeouts as a failure kind. Never parse a partial response. An
  aborted call looks like an empty JSON body otherwise.
- Never hold a row lock across LLM calls. A run executes in one transaction,
  so anything locked before the first call stays locked until the last one.
- Most triage time is the three sequential LLM stages. Use a non-reasoning
  model for structured stages and lower `reasoning_effort`.
  `AI_AGENT_KNOWLEDGE_LLM_PLANNER=0` turns off the LLM planner for knowledge
  search.
- GLPI 10 stores `&`, `<` and `>` as numeric entities, including the `>`
  separator in category paths. Decode at the provider boundary
  (`decodeNumericHtmlEntities` in `common/html-entities.ts`).
- One timed-out monitoring call fails the whole diagnosis. The per-request
  timeout is configurable on the monitoring integration.
- A frozen or trial-expired tenant must never reach an LLM stage. Both
  pollers check the subscription first, and the sweeper holds queued
  executions.

## External Environment State

There are three different states to keep separate:

| Area | Current state |
| --- | --- |
| GLPI ticket import | Live. Plaid can import one GLPI ticket by numeric ID into one Kadratis task, including public followups and inline images where possible, after preview approval. |
| Public web search | Live when a web search key is configured (`BRAVE_SEARCH_API_KEY`, else the installation's AI settings). Two surfaces share that readiness gate: the Plaid chat `web_search` tool (also gated by the tenant chat web-search toggle) and the per-agent control-plane `web_search` capability (gated by each agent's own web-search setting, independent of the chat toggle). Queries are sanitized to strip internal identifiers before they leave the control plane. |
| Provider contracts | Live as capability contracts and dispatcher paths for monitoring, ticketing, virtualization, directory, and automation. |
| In-tree provider implementations | Mock/contract implementations. Non-mock adapter configurations currently return unavailable in this control-plane build. |
| External MCP bridge | Live as governed read-only snapshots and a mock transport for internal/scheduler/alert surfaces. Live external transports are not enabled, and external MCP bridge tools are not re-exported through Kadratis MCP. |
| Automation catalog | Live control-plane machinery for allowlisted jobs, variable schemas, dry runs, approval-gated launch requests, idempotency, cooldowns, and output reads. Production launches are blocked in the current implementation. |
| Live-readiness harness | Live test harness and safe target model for GLPI, PRTG, Nutanix, Active Directory, AWX dry-run, and GLPI sandbox-write scenarios. It is a gated readiness/contract mechanism, not a general production adapter claim. |

This means Kadratis already has the control-plane foundation for native IT
environment interaction, but public documentation should not imply that every
monitoring, ticketing, collaboration, directory, virtualization, or automation
platform is connected out of the box.

## Model-Agnostic Design

Plaid is model-agnostic at the provider boundary. `AiProviderRegistry` registers
adapters for:

- Anthropic
- OpenAI
- Ollama
- custom OpenAI-compatible endpoints

Each adapter implements the same provider interface for configuration
validation, streaming, message conversion, and tool-call events. Tenant settings
choose custom provider configuration, while platform AI configuration supports a
built-in provider mode with rate limits and monthly usage accounting.

The tool and capability layers are independent from any one model. The model
receives JSON schemas, emits tool calls, and the backend decides which tools are
available for the tenant, user, surface, and turn.

## Enterprise Constraints

Plaid is designed around enterprise controls rather than added after the fact:

- **Tenant isolation**: domain data access and tool execution run inside
  tenant-scoped database sessions; control-plane tables and domain tables use
  RLS.
- **RBAC**: readable entity types and writable mutation tools are filtered by
  user permissions and business resources.
- **Approval gates**: non-read actions become previews or action requests before
  execution.
- **Auditability**: runs, tool executions, evidence, action requests, approvals,
  and domain audit rows preserve the chain of action.
- **Redaction**: evidence capture redacts secret-like keys, bearer tokens, email
  addresses, IP addresses, and configured fields.
- **Secrets handling**: adapter credential references point to tenant-scoped
  environment or secret references; plaintext-looking credentials are rejected.
- **MCP least privilege**: API keys have scopes, allowlists, denylists,
  read-only max effect, per-key rate limits, revocation metadata, and audit.
- **Emergency pause**: tenant-scoped pauses can block capabilities by name,
  category, or effect.
- **Automation guardrails**: automation jobs must be cataloged, target selectors
  are allowlisted, broad selectors are rejected, dry-run evidence can be
  required, blast radius and cooldowns are enforced, and production launch is
  blocked in the current implementation.

## Roadmap

These items are direction, not current out-of-the-box functionality:

- production adapter implementations for monitoring, ticketing, directory,
  virtualization, communication, and automation providers
- broader GLPI behavior beyond the current import-by-ticket-ID flow
- live external MCP transports beyond the current mock/snapshot bridge
- read-write MCP with a durable approval protocol suitable for external clients
- scheduler and alert-triggered routines beyond the current mock diagnostic and
  policy-controlled foundations
- production controlled-autonomy policies beyond the current mock-only safety
  boundary
- richer user-facing administration for provider adapters, action requests,
  live-readiness targets, and control-plane audit review

## Code References

- `backend/src/ai/ai-chat.controller.ts`
- `backend/src/ai/ai-chat-orchestrator.service.ts`
- `backend/src/ai/ai-system-prompt.service.ts`
- `backend/src/ai/ai-context-profile.ts`
- `backend/src/ai/ai-tool.registry.ts`
- `backend/src/ai/query/ai-query.executor.ts`
- `backend/src/ai/ai-mcp.controller.ts`
- `backend/src/ai/control-plane/capability/capability-contract.ts`
- `backend/src/ai/control-plane/capability/ai-capability.registry.ts`
- `backend/src/ai/control-plane/dispatcher/ai-capability-dispatcher.service.ts`
- `backend/src/ai/control-plane/agent-control/ai-agent-control.service.ts`
- `backend/src/ai/web-search/brave-search.service.ts`
- `backend/src/ai/control-plane/action-request/ai-action-request.service.ts`
- `backend/src/ai/control-plane/approval/ai-approval.service.ts`
- `backend/src/ai/control-plane/evidence/ai-evidence.service.ts`
- `backend/src/ai/control-plane/providers/provider-registry.service.ts`
- `backend/src/ai/control-plane/mcp/ai-mcp-exposure.service.ts`
- `backend/src/ai/control-plane/mcp/ai-external-mcp-bridge.service.ts`
- `backend/src/ai/control-plane/live-readiness/ai-live-contract-harness.service.ts`
