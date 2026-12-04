# Where each setting lives

Settings live at four levels:

- **My account**: what applies to you alone, such as your profile and your notifications.
- **Modules**: the settings of one module, under its own menu, such as the budget columns or the portfolio scoring criteria.
- **Administration**: what applies to the whole organization, such as users, roles and authentication.
- **Installation**: what applies to the installation itself, such as email and scheduled tasks. On your own servers, the Administrator role with access to all data sets it. On the cloud service, the operator of the service does.

The [All settings](all-settings.md) page of the application leads to the same pages, filtered by your rights. The tables below give, for each page, its menu path, the settings it holds, the right needed to change them and the page of this manual that describes it.

## My account

| Page | Menu | Settings | Right needed to change them | Manual |
|---|---|---|---|---|
| **Profile** | My account | First name · Last name · Job title · Business phone · Mobile phone · Language | Any signed-in person | [My account > Profile](my-account.md#profile) |
| **Security** | My account | Current password · New password · Confirm new password · Change password | An account with a password of its own | [My account > Security](my-account.md#security) |
| **Notifications** | My account | Email notifications · Task notifications · Portfolio notifications · Budget notifications · Expiration warnings | Any signed-in person | [My account > Notifications](my-account.md#notifications) |
| **Appearance** | My account | Light · Dark · System | Any signed-in person | [My account > Appearance](my-account.md#appearance) |
| **Connected apps** | My account | Connected applications · API keys · Disconnect · Revoke | AI MCP: Reader | [Connected apps](connected-apps.md) |
| **Customize the home page** |  | Add a tile · Hide the tile · Tile options · Hide the section | Any signed-in person | [My Dashboard > Dashboard tiles](my-dashboard.md#dashboard-tiles) |

## Modules

| Page | Menu | Settings | Right needed to change them | Manual |
|---|---|---|---|---|
| **Settings** | Budget management | Settings · Operations | (Budget settings and operations: Admin or Budget: Admin or ((Budget: Reader or Budget settings and operations: Reader) and (Companies: Admin or Departments: Admin))) and access to all data | [Budget settings](budget-operations.md) |
| **Currencies** | Budget management > Settings | Reporting currency · Default currency · Allowed currencies · Exchange rates | Budget settings and operations: Admin and access to all data | [Currencies](currencies.md) |
| **Budget columns** | Budget management > Settings | Name · Shown · Follows the spread and the lines · Default | Budget settings and operations: Admin and access to all data | [Budget settings > Budget columns](budget-operations.md#budget-columns) |
| **Default allocation method** | Budget management > Settings | Default method · Company scope · Companies · Fiscal year | Budget settings and operations: Admin and access to all data | [Budget settings > Default Allocation Method](budget-operations.md#default-allocation-method) |
| **Freeze / unfreeze data** | Budget management > Settings | Column · Unfreeze both · Freeze both · Frozen | Budget settings and operations: Admin and access to all data | [Budget settings > Freeze / Unfreeze Data](budget-operations.md#freeze-unfreeze-data) |
| **Copy budget columns** | Budget management > Settings | Amounts · Allocations · Destination column · Destination year | Budget: Admin and access to all data | [Budget settings > Copy Budget Columns](budget-operations.md#copy-budget-columns) |
| **Clear a budget column** | Budget management > Settings | Budget column · Year · Clear column | Budget: Admin and access to all data | [Budget settings > Clear a budget column](budget-operations.md#reset-budget-column) |
| **Freeze master data** | Budget management > Settings | Companies metrics · Departments metrics · Companies · Departments | (Budget: Reader or Budget settings and operations: Reader) and (Budget settings and operations: Admin or Companies: Admin or Departments: Admin) and access to all data | [Freeze master data and copy yearly metrics > Freeze master data](master-data-operations.md#freeze-master-data) |
| **Copy yearly metrics** | Budget management > Settings | Source year · Destination year · Company metrics · Data sources | (Budget: Reader or Budget settings and operations: Reader) and (Budget settings and operations: Admin or Companies: Admin or Departments: Admin) and access to all data | [Freeze master data and copy yearly metrics > Copy yearly metrics](master-data-operations.md#copy-yearly-metrics) |
| **Contract settings** | Budget management > Contracts | Decision window before the cancellation deadline (days) · Settings · Contract settings | Contracts: Admin and access to all data | [Contracts > Decision window](contracts.md#decision-window) |
| **IT landscape settings** | IT landscape > Settings | Classifications and continuity · Business criticality · Cyber criticality · Data confidentiality · Recovery waves · Cloud providers · Hosting types · Administration zones · Asset types · Connection types · Domains · Entities · IP address types · Network zones · Server roles · Subnets · Technology families · Access methods · Application categories · Integration patterns · Interface authentication modes · Interface data categories · Interface data formats · Interface protocols · Interface trigger types · Lifecycle statuses · Incident categories | IT landscape settings: Admin | [IT landscape settings](it-ops-settings.md) |
| **Netbox** | IT landscape > Settings | Clusters · Netbox site · Netbox role · Netbox platform · Synchronise now | Infrastructure: Admin | [Netbox synchronisation](netbox.md) |
| **Scoring criteria** | Portfolio > Settings | Mandatory requests automatically score 100 points · Evaluation criteria · Add criterion · Weight · Inverted | Portfolio settings: Admin | [Portfolio Settings > Scoring Criteria](portfolio-settings.md#scoring-criteria) |
| **Skills** | Portfolio > Settings | Add skill · Add default values · Skill name · Category | Portfolio settings: Admin | [Portfolio Settings > Skills](portfolio-settings.md#skills) |
| **Phase templates** | Portfolio > Settings | Add template · Phases · Template name · Milestone | Portfolio settings: Admin | [Portfolio Settings > Phase Templates](portfolio-settings.md#phase-templates) |
| **Classification** | Portfolio > Settings | Sources · Categories & streams · Task types | Portfolio settings: Admin | [Portfolio Settings > Classification](portfolio-settings.md#classification) |
| **Teams** | Portfolio > Settings | Add team · Add default values · Members · Create team | Portfolio settings: Admin | [Portfolio Settings > Teams](portfolio-settings.md#teams) |
| **Contract types** | Portfolio > Settings | Add contract type · Add default values · Contributors · Create contract type | Portfolio settings: Admin | [Portfolio Settings > Contract Types](portfolio-settings.md#contract-types) |
| **Shared context** | AI agents | Profiles · Description · Name · Context lines | AI agents offered by the installation and AI agents: Reader and (AI agents: Admin or AI settings: Admin) | [AI Agents: Shared context](agents-shared-context.md) |
| **Settings** | AI agents > Overview | Objective · Targeting · Capabilities · Knowledge and web sources · Operating settings · AI model | AI agents offered by the installation and AI agents: Reader and (AI agents: Admin or AI settings: Admin) | [AI Agents: Overview](agents-overview.md) |
| **Manage types** | Knowledge | Name · Description · Order · Stop offering · Default | Knowledge: Admin | [Knowledge > Templates and document types](knowledge.md#templates-and-document-types) |
| **Manage library** | Knowledge | Library name · Owner · Restricted access | Knowledge: Reader and the right to manage the library, given on each library | [Knowledge > Libraries](knowledge.md#libraries) |

## Administration

| Page | Menu | Settings | Right needed to change them | Manual |
|---|---|---|---|---|
| **Users** | Administration | Invite · Import CSV · Disable · Account type · Access | Users: Admin | [Users](users.md) |
| **Roles** | Administration | Role name · Description · New role · Duplicate | Users: Admin | [Roles](roles.md) |
| **Data access** | Administration | Person · Nodes · Roles · Import CSV | Users: Admin and access to all data | [Data access](data-access.md) |
| **Audit log** | Administration | User · Action · Table · Before · After | Organization: Reader and access to all data | [Audit log](audit-log.md) |
| **Billing** (cloud only) | Administration | Change plan · Manage payment · VAT number · Invoicing information | Billing: Reader and (the Administrator role or Billing: Admin) | [Billing](billing.md) |
| **Authentication** | Administration | Microsoft Entra ID · Directory (tenant) ID · Connect · Test sign-in · Sync now · Daily sync · Microsoft Entra application (installation) · Application (client) ID (installation) | Organization: Admin and Users: Admin and access to all data | [Authentication](authentication.md) |
| **Branding** | Administration | Primary colors · Light mode primary · Dark mode primary · Upload logo · Use the workspace name · Use the light mode logo | Organization: Admin | [Branding](branding.md) |
| **Sample data** (cloud only) | Administration | Load sample data · Erase everything and start over · Status | The Administrator role | [Sample data](sample-data.md) |
| **AI models** | Administration > Artificial intelligence | Model · Default · Input price / M tokens · API key | AI settings: Admin | [AI models](ai-models.md) |
| **Kad** | Administration > Artificial intelligence | Model used by Kad · Enable chat · Enable MCP · Web search · Conversation retention (days) · Key max lifetime (days) · Web search key (installation) · Maximum length of a Kad answer (tokens) (installation) | AI settings: Admin | [Kad Settings](ai-settings.md) |
| **Usage & costs** | Administration > Artificial intelligence | Token usage · Active users (30d) · Cost by agent · Agents this month | AI settings: Admin | [Usage & costs](ai-usage.md) |
| **Integrations** | Administration > Integrations | GLPI integration · GLPI URL · App token · User token · Monitoring: PRTG · Server address · API key · Netbox inventory | AI settings: Admin or Infrastructure: Admin | [Integrations](integrations.md) |

## Installation

| Page | Menu | Settings | Right needed to change them | Manual |
|---|---|---|---|---|
| **Email** | Administration > Installation | SMTP server · Resend · Server address · Port · Implicit TLS · User name · Sender · API key | The Administrator role and access to all data | [Email](email.md) |
| **Security** | Administration > Installation | Sessions and links · Inactivity before sign-out · Password reset link · Invitation link · Retention · Sign-in events | The Administrator role and access to all data | [Security](security.md) |
| **External feeds** | Administration > Installation | Vulnerabilities (NVD, CISA, EPSS, ENISA) · Published CVE list (CVE.org) · Technology catalog (endoflife.date) · NVD API key | The Administrator role and access to all data | [External feeds](external-feeds.md) |
| **Scheduled tasks** | Administration > Installation | Schedule · Enabled · Last run · Run now | The Administrator role and access to all data | [Scheduled Tasks](scheduled-tasks.md) |
| **Configuration file** | Administration > Installation | Set in the file · Set on the screen · Default value · Filter the variables | The Administrator role and access to all data | [Configuration file](on-premise/configuration-file.md) |

The platform host of the cloud service has pages of its own, used by the operator of the service. They are not listed here.
