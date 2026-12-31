# Where each setting lives

Settings live at four levels:

- **My account**: what applies to you alone, such as your profile and your notifications.
- **Modules**: the settings of one module, under its own menu, such as the budget columns or the portfolio scoring criteria.
- **Administration**: what applies to the whole organization, such as users, roles and authentication.
- **Installation**: what applies to the installation itself, such as email and scheduled tasks. On your own servers, the Administrator role with access to all data sets it. On the cloud service, the operator of the service does.

The [All settings](all-settings.md) page of the application leads to the same pages, filtered by your rights. The tables below give, for each page, its menu path, the settings it holds, the right needed to change them and the page of this manual that describes it.

## My account

| Page | Settings | Right needed to change them | Manual |
|---|---|---|---|
| My account > **Profile** | First name · Last name · Job title · Business phone · Mobile phone · Language | Any signed-in person | [My account > Profile](my-account.md#profile) |
| My account > **Security** | Current password · New password · Confirm new password · Change password | An account with a password of its own | [My account > Security](my-account.md#security) |
| My account > **Notifications** | Email notifications · Task notifications · Portfolio notifications · Budget notifications · Expiration warnings | Any signed-in person | [My account > Notifications](my-account.md#notifications) |
| My account > **Appearance** | Light · Dark · System | Any signed-in person | [My account > Appearance](my-account.md#appearance) |
| My account > **Connected apps** | Connected applications · API keys · Disconnect · Revoke | AI MCP: Reader | [Connected apps](connected-apps.md) |
| My account > **Customize the home page** | Add a tile · Hide the tile · Tile options · Hide the section | Any signed-in person | [My Dashboard > Dashboard tiles](my-dashboard.md#dashboard-tiles) |

## Modules

| Page | Settings | Right needed to change them | Manual |
|---|---|---|---|
| Budget > **Settings** | Settings · Operations | (Budget settings and operations: Admin or Budget: Admin or ((Budget: Reader or Budget settings and operations: Reader) and (Companies: Admin or Departments: Admin))) and access to all data | [Budget settings](budget-operations.md) |
| Budget > Settings > **Currencies** | Reporting currency · Default currency · Allowed currencies · Exchange rates | Budget settings and operations: Admin and access to all data | [Currencies](currencies.md) |
| Budget > Settings > **Budget columns** | Name · Shown · Follows the spread and the lines · Default | Budget settings and operations: Admin and access to all data | [Budget settings > Budget columns](budget-operations.md#budget-columns) |
| Budget > Settings > **Default allocation method** | Default method · Company scope · Companies · Fiscal year | Budget settings and operations: Admin and access to all data | [Budget settings > Default Allocation Method](budget-operations.md#default-allocation-method) |
| Budget > Settings > **Freeze / unfreeze data** | Column · Unfreeze both · Freeze both · Frozen | Budget settings and operations: Admin and access to all data | [Budget settings > Freeze / Unfreeze Data](budget-operations.md#freeze-unfreeze-data) |
| Budget > Settings > **Copy budget columns** | Amounts · Allocations · Destination column · Destination year | Budget: Admin and access to all data | [Budget settings > Copy Budget Columns](budget-operations.md#copy-budget-columns) |
| Budget > Settings > **Clear a budget column** | Budget column · Year · Clear column | Budget: Admin and access to all data | [Budget settings > Clear a budget column](budget-operations.md#reset-budget-column) |
| Budget > Settings > **Freeze master data** | Companies metrics · Departments metrics · Companies · Departments | (Budget: Reader or Budget settings and operations: Reader) and (Budget settings and operations: Admin or Companies: Admin or Departments: Admin) and access to all data | [Freeze master data and copy yearly metrics > Freeze master data](master-data-operations.md#freeze-master-data) |
| Budget > Settings > **Copy yearly metrics** | Source year · Destination year · Company metrics · Data sources | (Budget: Reader or Budget settings and operations: Reader) and (Budget settings and operations: Admin or Companies: Admin or Departments: Admin) and access to all data | [Freeze master data and copy yearly metrics > Copy yearly metrics](master-data-operations.md#copy-yearly-metrics) |
| Budget > Contracts > **Contract settings** | Decision window before the cancellation deadline (days) · Settings · Contract settings | Contracts: Admin and access to all data | [Contracts > Decision window](contracts.md#decision-window) |
| IT landscape > Settings > **IT landscape settings** | Classifications and continuity · Business criticality · Cyber criticality · Data confidentiality · Recovery waves · Cloud providers · Hosting types · Administration zones · Asset types · Connection types · Domains · Entities · IP address types · Network zones · Server roles · Subnets · Technology families · Access methods · Application categories · Integration patterns · Interface authentication modes · Interface types · Interface data categories · Interface data formats · Interface protocols · Interface trigger types · Lifecycle statuses · Incident categories | IT landscape settings: Admin | [IT landscape settings](it-ops-settings.md) |
| IT landscape > Settings > **Vulnerabilities** | Operating systems · Record the utilities read in the inventory · Include the utilities in vulnerability alerts · Email notifications · Severity · Vulnerabilities to confirm · Notify when nobody is responsible · Kad checks each import | IT landscape settings: Admin | [IT landscape settings](it-ops-settings.md) |
| IT landscape > Settings > **Netbox** | Clusters · Netbox site · Netbox role · Netbox platform · Synchronise now | Infrastructure: Admin | [Netbox synchronisation](netbox.md) |
| IT landscape > Settings > **GLPI** | Place in GLPI · Location · Locations in GLPI | Infrastructure: Admin | [Inventory import](inventory-import.md) |
| Portfolio > Settings > **Scoring criteria** | Mandatory requests automatically score 100 points · Evaluation criteria · Add criterion · Weight · Inverted | Portfolio settings: Admin | [Portfolio Settings > Scoring Criteria](portfolio-settings.md#scoring-criteria) |
| Portfolio > Settings > **Skills** | Add skill · Add default values · Skill name · Category | Portfolio settings: Admin | [Portfolio Settings > Skills](portfolio-settings.md#skills) |
| Portfolio > Settings > **Phase templates** | Add template · Phases · Template name · Milestone | Portfolio settings: Admin | [Portfolio Settings > Phase Templates](portfolio-settings.md#phase-templates) |
| Portfolio > Settings > **Classification** | Sources · Categories & streams · Task types | Portfolio settings: Admin | [Portfolio Settings > Classification](portfolio-settings.md#classification) |
| Portfolio > Settings > **Teams** | Add team · Add default values · Members · Create team | Portfolio settings: Admin | [Portfolio Settings > Teams](portfolio-settings.md#teams) |
| Portfolio > Settings > **Contract types** | Add contract type · Add default values · Contributors · Create contract type · Daily cost | Portfolio settings: Admin or (Portfolio settings: Reader and Portfolio costs: Admin) | [Portfolio Settings > Contract Types](portfolio-settings.md#contract-types) |
| AI agents > **Shared context** | Profiles · Description · Name · Context lines | AI agents offered by the installation and AI agents: Reader and (AI agents: Admin or AI settings: Admin) | [AI Agents: Shared context](agents-shared-context.md) |
| AI agents > Overview > **AI agent settings** | Objective · Targeting · Capabilities · Knowledge and web sources · Operating settings · AI model | AI agents offered by the installation and AI agents: Reader and (AI agents: Admin or AI settings: Admin) | [AI Agents: Overview](agents-overview.md) |
| Knowledge > **Manage types** | Name · Description · Order · Stop offering · Default | Knowledge: Admin | [Knowledge > Templates and document types](knowledge.md#templates-and-document-types) |
| Knowledge > **Manage library** | Library name · Owner · Access mode | Knowledge: Reader and the right to manage the library, given on each library | [Knowledge > Libraries](knowledge.md#libraries) |

## Administration

| Page | Settings | Right needed to change them | Manual |
|---|---|---|---|
| Administration > **Users** | Invite · Import CSV · Disable · Account type · Access | Users: Admin | [Users](users.md) |
| Administration > **Roles** | Role name · Description · New role · Duplicate | Users: Admin | [Roles](roles.md) |
| Administration > **Data access** | Person · Nodes · Roles · Import CSV | Users: Admin and access to all data | [Data access](data-access.md) |
| Administration > **Audit log** | User · Action · Table · Before · After | Organization: Reader and access to all data | [Audit log](audit-log.md) |
| Administration > **Billing** (cloud only) | Change plan · Manage payment · VAT number · Invoicing information | Billing: Reader and (the Administrator role or Billing: Admin) | [Billing](billing.md) |
| Administration > **Authentication** | Microsoft Entra ID · Connect · Sync now · Daily sync · Microsoft Entra application (installation) · Application (client) ID (installation) · OpenID Connect · Test sign-in | Organization: Admin and Users: Admin and access to all data | [Authentication](authentication.md) |
| Administration > **Branding** | Primary colors · Light mode primary · Dark mode primary · Upload logo · Light mode logo · Dark mode logo · Use the workspace name · Use the light mode logo | Organization: Admin | [Branding](branding.md) |
| Administration > **Sample data** (cloud only) | Load sample data · Erase everything and start over · Status | The Administrator role | [Sample data](sample-data.md) |
| Administration > Artificial intelligence > **AI models** | Model · Default · Input price / M tokens · API key | AI settings: Admin | [AI models](ai-models.md) |
| Administration > Artificial intelligence > **Kad** | Model used by Kad · Enable chat · Enable MCP · Web search · Conversation retention (days) · Key max lifetime (days) · Web search key (installation) · Maximum length of a Kad answer (tokens) (installation) | AI settings: Admin | [Kad Settings](ai-settings.md) |
| Administration > Artificial intelligence > **Usage & costs** | Token usage · Active users (30d) · Cost by agent · Agents this month | AI settings: Admin | [Usage & costs](ai-usage.md) |
| Administration > Integrations > **Integrations** | GLPI integration · GLPI URL · App token · User token · Monitoring: PRTG · Server address · API key · Netbox inventory | AI settings: Admin or Infrastructure: Admin | [Integrations](integrations.md) |

## Installation

| Page | Settings | Right needed to change them | Manual |
|---|---|---|---|
| Administration > Installation > **Email** | SMTP server · Resend · Server address · Port · Implicit TLS · User name · Sender · API key | The Administrator role and access to all data | [Email](email.md) |
| Administration > Installation > **Security** | Sessions and links · Inactivity before sign-out · Password reset link · Invitation link · Retention · Sign-in events | The Administrator role and access to all data | [Security](security.md) |
| Administration > Installation > **External feeds** | Vulnerabilities (NVD, CISA, EPSS, ENISA) · Published CVE list (CVE.org) · Fixes announced by vendors, by Kadratis (CC BY-SA 4.0) · Linux packages · Technology catalog (endoflife.date) · NVD API key | The Administrator role and access to all data | [External feeds](external-feeds.md) |
| Administration > Installation > **Scheduled tasks** | Schedule · Enabled · Last run · Run now | The Administrator role and access to all data | [Scheduled Tasks](scheduled-tasks.md) |
| Administration > Installation > **Configuration file** | Set in the file · Set on the screen · Default value · Filter the variables | The Administrator role and access to all data | [Configuration file](on-premise/configuration-file.md) |

The platform host of the cloud service has pages of its own, used by the operator of the service. They are not listed here.
