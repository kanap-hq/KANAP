# Applications

Applications is your central registry for documenting the IT application landscape. It covers business applications, productivity tools, infrastructure services, and everything in between. Use it to track ownership, deployments, integrations, financial relations, and compliance information across your entire portfolio.

## Application categories

Every application or service belongs to a **category** that describes its primary purpose. This classification helps different stakeholders filter and focus on what matters to them.

| Category | Description | Examples |
|----------|-------------|----------|
| **Line-of-business** | Core business applications that support specific business processes | SAP, Salesforce, Workday, custom ERP |
| **Productivity** | End-user tools for daily work, including utilities and collaboration | Office 365, Acrobat Reader, Teams, Slack, Chrome |
| **Security** | Tools for protecting systems, data, and access | CrowdStrike, Okta, SIEM platforms, firewalls |
| **Analytics** | Reporting, business intelligence, and data warehouse tools | Power BI, Tableau, Snowflake |
| **Development** | Tools used by developers and DevOps teams | Python, Git, Jenkins, VS Code, Docker |
| **Integration** | Platforms that connect systems and move data | MuleSoft, Kafka, API gateways, ETL tools |
| **Infrastructure** | Foundational services that other systems depend on | PostgreSQL, Redis, Kubernetes, storage systems |

**Tips for classification**:
- Choose based on the application's **primary purpose**, not who manages it
- When in doubt, ask: "What is this tool mainly used for?"
- Categories can be customized in **IT Landscape > Settings** to match your organization's terminology

### Filtering by stakeholder

Different teams can use categories to focus on their area of responsibility:

| Stakeholder | Suggested filter |
|-------------|-----------------|
| Cybersecurity | Security category, or high criticality across all categories |
| Service Desk | Productivity + Line-of-business (user-facing applications) |
| Infrastructure | Infrastructure + Integration |
| Enterprise Architecture | All categories |

---

## Getting started { #getting-started }

Navigate to **IT Landscape > Applications** to see your list. To create an application:

1. Click **New application**. The application page opens with an empty title in the header. The rest of the page is dimmed.
2. Type the name of the application or service, up to 200 characters. See [Unique names](#unique-names).
3. Press Enter or Tab, or click **Create**. Kadratis creates the application at once. Its reference (`APP-12`) shows and all tabs open.

The new application is **Active**, in the default category. Change them in the header and the properties panel, then fill in the rest:

- **Category**: the primary purpose of this application (see categories above)
- **Lifecycle**: Active, Proposed, Deprecated, Retired, or any custom code defined in Settings
- **Supplier**: the supplier providing the software (links to your Suppliers master data)
- **Publisher**: the software publisher (e.g., Microsoft, SAP, Oracle)
- **Description**: what this application does
- **Classification**: **Business criticality**, cyber criticality, data confidentiality and recovery wave are chosen among the levels your organization defined in **IT Landscape > Settings**. Each option shows the level's definition. They stay unset until you choose them
- **Version**, **Go live**, **End of support**, **Retired date**: the current version and its dates. **End of support** and **Retired date** cannot be earlier than **Go live**
- **Licensing** and **Notes**: license terms and free-form internal notes
- **Can have child apps**: use this application as a "suite" that groups other applications

Pressing Escape in the title, clicking **Cancel** or leaving the page creates nothing, even with a name typed. A name that another application already uses is refused, with a message under the title.

### Creating or cancelling { #cancelling-a-creation }

While the application is being created, its header shows **Create** and **Cancel**. They stay until you leave the application. **Ctrl+S** works like the button shown.

- **Create** does the same as Enter: it creates the application and leaves it open with its reference. With an empty title, the title asks for one
- Once the application is created, **Create** becomes **Done**. **Done** saves what you are still typing and takes you back to where you started: the list or the previous screen
- **Cancel** closes without keeping anything. On an application already created, it deletes it. If you entered more than the name, a confirmation lists what will be deleted. You can cancel your own creation without the right to delete applications
- Once another person has changed it, or another record is linked to it, **Cancel** is refused

Leaving the application any other way keeps it. Delete it like any other application. The reference of a cancelled application is not used again.

### Unique names { #unique-names }

Two applications cannot share a name. The comparison ignores upper and lower case, and extra spaces, at either end or between two words: `CRM Sales` and ` crm  sales ` are the same name. When the name is taken, the message names the application that has it, with its reference (`APP-12`). The rule applies when you create, rename, copy or import an application, and when you create a new version.

Applications that already shared a name before this rule stay editable. Their name is checked only when it changes.

**Tip**: Start by documenting your most critical applications. Use the **Deployments** tab to capture which environments exist (Prod, QA, Dev) and which servers run them, then link interfaces, contracts and budget lines as you go.

**Permissions**:
- View: `applications:reader`
- Create / edit, change in bulk: `applications:member`
- Import / Export / Delete: `applications:admin`

---

## Working with the list { #working-with-the-list }

The Applications grid provides a comprehensive view of your application portfolio.

**Top scope filter (Show)**:
- **My apps**: shows apps where you are listed in the properties panel as either a **Business owner** or **IT owner**. Multi-owner entries are supported.
- **My team's apps**: shows apps where any member of your Portfolio team is listed as Business owner or IT owner. Your own ownership is also included in this scope. Disabled if you are not assigned to a Portfolio team.
- **All apps** (default): shows the full Applications grid with the standard default lifecycle filter behavior.
- Your selection is remembered across sessions: returning to the page restores your last choice.

**Default columns**:
- **Name**: Application name, with an "Included in: {suite}" line under it for an application included in a suite
- **Vulnerabilities to review**: the vulnerabilities still to review on the [tracked software](#tracked-software) of the application, on the technologies it declares or that its deployment servers have recorded, then, in orange, how many are critical or high (`5 · 2`). Empty for a disabled application or when none is left. Click it to open the [Vulnerabilities](vulnerabilities.md) page filtered on the application. Present when vulnerabilities are followed. See [What Kadratis counts](vulnerabilities.md#what-kanap-counts)
- **Category**: The application's primary purpose
- **Environments**: Coloured chips showing active environments (Prod, Pre-prod, QA, Test, Dev, Sandbox). Hover for the base URL and lifecycle.
- **Lifecycle**: Current status
- **Criticality**: Business importance level
- **Publisher**: Software publisher
- **Companies**: the companies that use the application, or **Whole group**
- **Created**: When the record was created

A cell with no value shows a dash.

**Default sort**: **Name** ascending (A to Z).

**Additional columns** (via column chooser):
- **Suites**: Parent suites this application belongs to
- **Supplier**: Linked supplier name
- **Business Owners** / **IT Owners**: Assigned owners (truncated, hover or click to see all)
- **Departments**: the departments chosen on the application
- **Derived users {year}**: the users counted for the companies and departments of the application in the current year, or the nearest year with data. A user count entered by hand replaces it. The header tooltip says so
- **Hosting**: Derived from server locations assigned to app deployments. An application on a cluster takes the locations of its members too
- **External Facing**: Whether the app is internet-accessible
- **SSO Enabled** / **MFA Enabled**: Authentication features
- **Data Integration / ETL**: Whether the app participates in data integrations
- **OPEX lines** / **CAPEX lines** / **Contracts**: Linked spend and contracts
- **Components**: Child applications (if this is a suite)
- **Data Class** / **Contains PII** / **Data Residency**: Compliance information
- **Cyber criticality**, **Recovery wave**, **RTO**, **RPO**, **Review state/date**: Classification and continuity fields

**Classification progress**: the Compliance tile on your dashboard shows how many applications you can see are reviewed, need a review, or still have classification fields to complete, plus the points that call for action. Each figure opens the applications list filtered accordingly. See [My dashboard](my-dashboard.md#compliance).

**Filtering**:
- Quick search: matches name and editor/publisher
- Criticality, cyber criticality, data class and recovery wave filters list their values in catalog order (most critical first, waves in restoration order).
- Most columns use checkbox set filters showing only values present in the current result set. **All** ticks every value and **None** unticks them all. The floating filter shows `All`, `None`, or `N selected` with an **x** to clear.
- **Companies** and **Departments** filter by their values. **Whole group** in the **Companies** filter finds the applications used by the whole group. A filter on a company finds them too.
- **Supplier**, **Business owners**, **IT owners** and **Data residency** filter by their values too. An application stays when one of its owners or countries is ticked. **Data residency** offers one box per country, and **(Blank)** for the applications that name none.
- A link or a remembered list that holds a text filter on one of these four columns opens without it. An **Equals** filter on **Supplier** that matches a value of the list exactly opens as that value, ticked.
- Retired applications are hidden by default; use the **Lifecycle** filter to include Retired.
- **Vulnerabilities to review** filters on **With severe vulnerabilities**, **With vulnerabilities** or **Without**, and sorts by the critical or high vulnerabilities, then by the total. Disabled applications come last and are in none of the filter values.

**Actions**:
- **New application**: Create a new entry (`applications:member`). See [Getting started](#getting-started)
- **Import**: Bulk import from a CSV file or an Excel workbook (`applications:admin`)
- **Export**: Export the applications the list shows to a CSV file or an Excel workbook (`applications:admin`). See [Export options](#export-options).
- **Copy item**: Duplicate the application ticked in the list, with all its core relations (`applications:member`). See [Copying applications](#copying-applications) for what is and is not copied.
- **Change the selection**: Change one field on the selected applications at once (`applications:member`). See [Changing applications in bulk](#changing-applications-in-bulk)
- **Change type**: Turn the selected applications into technologies or utilities (`applications:admin` and `infrastructure:member`). See [Changing the type of an application](#changing-type)
- **Delete Selected**: Remove selected applications (`applications:admin`). Select applications individually. This action is unavailable when you select all filtered rows from the header. You cannot delete an application that an interface uses as a source, target or middleware. This includes any application whose deployment an interface instance uses, even only to run a job. Disable the application or update the interfaces to stop using it. The confirmation lists the applications that will be kept and shows how many interfaces use each one. It also counts the deployments that will be deleted with the other applications and their links to other records.

### Changing applications in bulk { #changing-applications-in-bulk }

**Selecting applications**: With the right to edit applications, the list shows a box in front of each application. Tick applications one by one, or tick the box in the column header to take every application of the current filter and search, including those not loaded yet. Untick an application to leave it out. Changing the filters, the search or the **Show** scope clears the selection. Sorting keeps it.

**Changing a field**:

1. Select the applications, then click **Change the selection** (edit icon). The icon shows the number of applications selected
2. Choose the **Field**: **Business owners**, **IT owners**, **Companies**, **Category**, **Lifecycle**, **Business criticality** or **Cyber criticality**
3. Choose the **New value**. For owners, pick one or more people. The dialog counts the applications: how many will change, how many already have this value, and how many are refused. The count runs again at each new value
4. Click **Change 12 applications** (with your count) to confirm. The window then shows the outcome. Click **Close** to close it. The list behind it is already up to date

**Owners**: The people you choose replace the owners of that role on each application. The other role keeps its people: changing the **Business owners** leaves the **IT owners** as they are.

**Companies**: The companies you choose replace the companies of each application, one at least. The departments of a company removed go with it; those of the companies kept stay. A removal that would change interfaces or deployments of an application is refused for that application: remove the company from its page, which shows what goes with it (see [Removing a company](#removing-a-company)).

**Emptying a field**: For **Business owners**, **IT owners**, **Business criticality** and **Cyber criticality**, click **Empty the field** (eraser icon) beside the value. The value reads **Empty**. For owners, the role is left with nobody. **Companies**, **Category** and **Lifecycle** cannot be emptied.

**Good to know**:

- One change covers up to 5,000 applications. Above that, narrow the filters or select fewer applications
- If the list changes between the count and your confirmation, the dialog shows the new count. Check it, then confirm again
- If the count fails, click **Retry** beside the message to count again
- **Category**, **Lifecycle**, **Business criticality** and **Cyber criticality** list only the values still offered in **IT Landscape > Settings**
- A new business or cyber criticality marks a reviewed application **Review needed**, as on the application page
- Each changed application gets its own entry in its **History** tab
- [Kad](ai-assistant.md#changing-records-in-bulk) makes the same change when you ask for it in a conversation, with the same rights. Its preview lists the applications it changes, and you can leave some out before you approve it

---

## The Applications workspace

Click any row to open the workspace. The workspace has a **header** with quick metadata, a **properties panel** on the right (the application's identity card, always visible), and a **content area** in the centre that switches with each tab.

The tabs are **Overview**, **Deployments**, **Interfaces**, **Operations**, **Vulnerabilities** (when vulnerabilities are followed), **Compliance**, **Relations** and **History** (the changes made to the application, see [Record history](record-history.md)).

**Values no longer offered**: The category, the lifecycle, the access methods and the lifecycle of a deployment list the values still offered in [IT Landscape Settings](it-ops-settings.md). A value with **Stop offering** ticked stays on the applications that already have it, which keep it when they are saved. The other applications cannot take it, on this page, in bulk, in a CSV import or through Kad.

### Header

The header shows:
- **Application name** (editable in place)
- **Reference**: short identifier you can copy
- **Lifecycle** chip: click to change
- **Business criticality** chip: shows the level and opens a menu of the organization's levels
- **Severe vulnerabilities**, for example "3 severe": the critical or high vulnerabilities still to review on the application, with the colour of the highest one. An alert icon follows when some are known to be exploited. Click it to open the [Vulnerabilities](vulnerabilities.md) page filtered on the application. Shown only when the application has some
- **Version** chip (if a version is set): click to copy
- **Go live** date
- **Share**: copy a shareable link to this workspace
- **New version**: launch the version migration wizard (see [Version management](#version-management))
- **Change type** (`applications:admin` and `infrastructure:member`): see [Changing the type of an application](#changing-type)
- **Create** (then **Done**) and **Cancel**: shown while the application is being created, in place of the close button. See [Creating or cancelling](#cancelling-a-creation)
- **Delete**, a trash icon with its name in a tooltip (`applications:admin`): an application with interfaces gets the refusal and why, with Close only. Otherwise the confirmation names the application and counts the deployments deleted with it, along with its links to other records
- **Previous / Next**: walk through the filtered list without returning to the grid

### Properties panel

The panel is the application's identity card. It is shown on every tab and edited inline. Changes save automatically.

**Identity**:
- **Category**, **Supplier**, **Publisher**
- **Included in**: the suites this application belongs to. Pick one in **Add a suite**: the list offers the applications that have **Can have child apps** checked. Each name opens the suite. To remove one, hover its name and click the cross at its end. A suite can belong to another suite, but a link that would make a loop is refused (a suite inside one of its own components, for example)

**Version and lifecycle dates**:
- **Version**. When the [tracked software](#tracked-software) has versions, they show here and are changed in that section. Under it, **Previous version** opens the application this one was created from with **New version**, and **Next version** opens the applications created from it. These links show only when such applications exist
- **Go live**, **End of support**, **Retired date**. **End of support** and **Retired date** cannot be earlier than **Go live**. While **End of support** is empty, it shows the earliest one of the tracked software. A date you type replaces it

**Business processes and owners**:
- **Business processes**: the processes the application supports. Each name opens the process. Type in the field to search and add one; hover a name and click the cross to remove it. Each change is saved at once. The process shows the same link in its own **Applications** section. A disabled process stays listed, greyed out. Changing the list needs `business_processes:member` as well; without read access to business processes the field is hidden.
- **Business owners**: business stakeholders accountable for this application (multi-select)
- **IT owners**: IT team members responsible for technical support (multi-select)

To remove an owner, hover the name and click the cross at its end.

Removing an owner, a business process, a suite or a support contact shows a message with **Undo**, which puts it back.

**Companies and departments**: who uses the application.

- **Companies**: pick one or more companies. Each company and department shows its reference, such as `COMP-3` or `DEPT-4`, next to its name, and typing the reference finds it.
- **Whole group**, at the top of the list: the application is used by every company, including the companies created later. A new application starts with it. The list then shows every company ticked. Untick one to choose all the others, disabled companies included.
- **All** and **None**, under the list: **All** chooses the whole group. **None** unticks everything, so that you tick only the companies you want. The companies ticked after **None** are saved together when you close the list. Both buttons are hidden during a search.
- **Departments**: the list offers the departments of the companies chosen, grouped by company when there are several. A company with no department chosen counts whole (the field then shows **All departments**). A company with departments chosen counts by those departments only.
- An application is used by the whole group or by at least one company. If you untick everything and close the list, nothing changes and the field says so. To replace the only company, untick it, tick another one in the same list, then close the list.
- The number of users shows in a line under the departments, for example "250 users". Click it to open the **Calculation method**: **Derived** counts the IT users of each company counted whole and the headcount of each department chosen, for the current year or the nearest year with data. **Manual** takes the number you type in **Manual users**.

Each change is saved at once. A department chosen by an application cannot move to another company or be deleted: the refusal names the applications.

#### Removing a company { #removing-a-company }

The interfaces and the deployments of the application may depend on the company you remove (see [Companies of an interface](interfaces.md#companies-of-an-interface) and [Companies of a deployment](#deployments)). The change is then not saved straight away: a window lists first what goes with it.

- An interface restricted to other companies too loses the company. An interface whose only company was this one is deleted, with what it holds. The window counts it, for example its flows, instances, mappings, links and attachments.
- A deployment reserved for other companies too loses the company. A deployment whose only company was this one is deleted, with its server assignments and the flows that use it in interface instances. The window counts them. A shared deployment does not change.
- An interface instance restricted to this company and others loses it. The window names the companies it keeps.
- A flow is removed from an interface instance when its deployment would then serve none of the companies of that instance.
- The window also names the flows left without an instance, and the connections that lose their interface.

The same window opens when you untick a company in the **Companies** of a deployment, or in the **Companies** of an interface, and that change removes flows from interface instances.

Click **Remove** to confirm, or **Cancel** to keep the company. When the list changed in the meantime, the window says so and shows it again.

**When the removal is blocked**, the window lists what would go, says why, and offers **Close** only:

- Deleting an interface needs the Administrator level on applications. Ask an administrator of applications to delete it, or change its companies first.
- Deleting a deployment with its servers needs the Member level on infrastructure. Remove its servers first, or ask someone with that level.
- A deployment would be left with the same companies and name as another deployment of its environment. Rename or delete one of them first.
- An interface instance would be left with no company in its restriction. Remove the restriction or the instance first.
- The change reaches the companies of interface instances, which your access does not allow.

A change in bulk and an import refuse such a removal: make it from the application's page.

---

### Overview

The Overview tab is the application's narrative. It contains:

**Description**: A rich-text description of the application. The editor autosaves as you type. Anyone who can edit the application can edit its description, without a Knowledge permission. The description is kept as a managed document in Knowledge, titled with the application's reference and name, in the language of the person who created it. Renaming the application, in the workspace or by an import, updates that title. An import, the API and the assistant write this same description, and the export reads it. Each change they make is kept as a version of the document.

**Notes**: Free text, shown under the description only when the application has some (an import or the assistant can write them). It saves as you type.

**Connections**: A read-only summary built from the application's interfaces. For non-middleware apps it shows two rows: **Receives from** and **Sends to**. For ETL/middleware apps it shows a single **Connected to** row. Each entry is a clickable pill that opens the related application; "+ N more in Interfaces" jumps to the Interfaces tab.

**Knowledge**: Linked knowledge articles. If you have `knowledge:member`, you can create new articles directly from this section.

**Support**:
- A table of support contacts pulled from your Contacts master data. Each row shows the contact name, email, phone, and a free-text role (e.g., Account Manager, L1 Support).
- **Add contact** opens a dialog to pick a contact and set a role. A contact that does not exist yet can be created from the list. See [Contacts](contacts.md#creating-a-contact-from-a-contact-field).
- **Support notes**: free-form text for support arrangements (SLA, escalation paths, on-call info).

---

### Deployments { #deployments }

The Deployments tab documents where the application actually runs: one block per deployment, with the servers attached to each.

**Environments**: Production, Pre-prod, QA, Test, Dev, Sandbox. An environment can hold several deployments, for example one production per company or per region.

**For each deployment you can capture**:
- **Name**: optional. It tells apart the deployments of one environment, for example "Europe" or "Lyon plant"
- **Companies**: the companies the deployment serves (see below)
- **Lifecycle**: the status of this deployment (Active, Proposed, Deprecated, Retired, etc.)
- **Base URL**: the access URL of this deployment
- **SSO enabled** / **MFA supported**
- **Notes**

**Add deployment** opens a dialog with these fields. A new deployment starts on the first environment that has none yet. Two deployments of the same environment, with the same companies and the same name, are refused: give one of them a name, or other companies. The lifecycle chip on a deployment header can also be changed inline from a popup menu. A deployment that still has servers or is used by an interface instance cannot be deleted. Click its delete icon to see what still uses it: a window names up to three of its servers, counts the others and counts the interface flows. Remove them first.

Choose the environment when you create a deployment. Both this tab and Kad keep that environment fixed. To move work to another environment, create a deployment there and choose it in the affected instances, on the [Instances tab](interfaces.md#instances) of each interface. Changing the environment of an interface instance keeps its deployments in place.

**Companies of a deployment**: the field shows when the application has companies, and offers those companies only.

- **All companies of the application** is ticked by default. The deployment is then shared: it serves every company of the application, including a company added to the application later.
- Ticking companies reserves the deployment for them. Tick **All companies of the application** again, or untick the last company, to share it again.
- Unticking a company that interface instances depend on opens the window of [Removing a company](#removing-a-company) before anything is saved. So does a shared deployment reserved for some companies when instances depend on the others.

**Header of a deployment**: each block starts with the environment and the name of the deployment, its lifecycle, then its **Companies**: their names, or **All companies of the application** for a shared deployment. Beyond two companies, the header shows the first two and a count, and its tooltip names them all. When the application has no companies, the header shows none. The base URL, SSO and MFA are in the deployment's edit window.

**Label of a deployment**: the only deployment of an environment is named by its environment and its name when it has one, for example "Production" or "Production · Europe". When an environment holds several, each one is named by its environment, its name and its companies, for example "Production · Europe · Company A", or "all companies" for a shared one. Beyond two companies, the label shows the first two and a count, and its tooltip names them all. The servers, the interfaces, the maps, the history and Kad use the same label. On the Deployments tab, the companies are shown beside the label, in the header.

**Servers per deployment**: Each deployment block shows a table of assigned servers:

| Column | What it shows |
|--------|---------------|
| **Server** | Asset name (clickable) |
| **Role** | e.g., Web, Database, Application (from the server role list in Settings) |
| **Hosting** | Derived from the asset's location |
| **Since** | Date the server was assigned to this deployment |

Click **Add server** on the deployment header to attach an asset. The picker lists the clusters with their members under their name. The assignment of a cluster reaches its members in service: they show under the cluster's row, without actions. Change the assignment on the cluster. When you pick a member of a cluster, Kadratis asks whether to assign the cluster or this server only. See [Applications on a cluster](assets.md#applications-on-a-cluster). Adding, changing or removing a server needs `applications:member` and `infrastructure:member`.

When the application is assigned directly to each member in service of a cluster, a line under the table names them, with a button to assign the application to the cluster (**Assign to** and its name). After a confirmation, the cluster takes the assignment and the members' own assignments are removed. The application then stays available as long as one member stands.

**Tip**: Document servers in **IT Landscape > Assets** first, then link them here. The asset's Operations tab shows the same assignments in reverse, under **Hosted applications**.

---

### Interfaces

The Interfaces tab shows all integrations this application participates in, as source, target, or middleware. The tab badge counts the interfaces.

The rows are grouped by deployment of the application, each group titled by the deployment's [label](#deployments). A row is one interface instance that uses the deployment, with:

- **Interface name**: click it, or the row, to open the interface
- **Instance** shows the name or environment and the status of each usage. Two instances with the same name have separate rows. Open a row to go to that instance.
- **Role**: Source, Middleware or Target
- **Other application** lists the applications that send or receive data on this route. Select a name to open the application.
- **Via middleware**: the middleware applications of the interface, other than this one

The interfaces without any instance on this application come last, under **No instance on this application**.

**Tip**: Interfaces are managed from the Interfaces page. This tab is read-only, and the fastest way to navigate between connected applications.

---

### Operations { #operations }

The Operations tab holds how users access the application (**Technical**), then the technologies it depends on (**Technologies**). When vulnerabilities are not followed, the [tracked software](#tracked-software) sits between the two.

**Technical**:
- **Access methods** (multi-select): how users access this application. Options are configurable in [IT Landscape Settings](it-ops-settings.md). Defaults include Web, Locally installed application, Mobile application, Proprietary HMI (industrial interface), Terminal / CLI, VDI / Remote Desktop, Kiosk.
- **External facing**: whether the application is accessible from the internet
- **Data integration / ETL**: whether the application participates in data integration pipelines (also flips this app into "middleware" mode for the Interfaces and Connections views). Check it before using the application as middleware. To uncheck it, first remove the application from the routes that use it as middleware
- **Can have child apps**: turn this application into a Suite that groups other applications. You cannot uncheck it while applications are included in the suite: remove them from the suite first

#### Technologies { #application-technologies }

**Technologies** lists what the application depends on, from two sources shown in the **Link** column. Columns: reference (`TEC-4`), name, family, versions, link, servers it comes through (**Via**), end of support.

- **Declared**: someone linked the technology to the application, for example Entra ID for an application that signs users in through it.
- **Hosted**: a server of one of its deployments carries the technology, a member of a cluster it is assigned to included. **Via** names the server, and the host when the technology runs on the host of a virtual machine. Disabled deployments do not count.

A technology can be both. A dash in the version column means the version is not known. The [exact version](technologies.md#exact-version) shows in place of the version when it is recorded. What the application declares gives way to its servers: a declaration without a version, or without the number a server gives, is not written beside them, and adds no vulnerability of its own. **End of support** gives the date the [End of support](end-of-support.md) report gives for the most urgent of its versions: the end that has passed, or the next one to come. It turns orange within 12 months of that end or once only extended support remains, and red once every end has passed. Hover it to see the state and the end of standard and extended support. The section needs `infrastructure:reader`.

**Adding a technology**: click **Add**, choose the technology, then its version: an existing one, a new one you type, or **Version unknown**. When the application has deployment servers in service, a last step offers to record the technology at the same version, and the same exact version, on them, for example "Also record PHP 8.2 on". Each server shows its environments and roles. Nothing is ticked: tick the servers that run it, then click **Add**. A server that already has the technology shows **Already recorded** and keeps its own version. An operating system is not offered here: set it on the server's page. Closing the list adds nothing.

**Changing a declared technology**: click its version to choose another one, or to type its **Exact version** above the list. When no server of the application carries a declared technology, the server icon at the end of its row (**Record on a server**) offers the same list of servers. A hosted technology is changed on the server: click the server in **Via** to open its page.

To add, change or remove a declared technology, and to record it on servers, you need `applications:member` and `infrastructure:member`. A hosted technology has no cross: remove it from the server instead.

### Vulnerabilities { #application-vulnerabilities }

This tab shows when vulnerabilities are followed. Its badge gives the number of distinct vulnerabilities to review, in the alerts. The tab holds the software the application is (**Tracked software**), its vulnerabilities, then the vulnerability identifiers of the software.

#### Tracked software { #tracked-software }

An application can be a published product, such as WordPress or Grafana. When you track this software, its versions, ends of support and vulnerabilities show on the application. You need `applications:member` to change this section.

**Choosing the software**: when the name of the application looks like a known product, Kadratis asks, for example "Is it WordPress, by WordPress Foundation?"

- **Yes, track it** confirms.
- **Other software**, or **Choose a software** when there is no proposal, opens a search in the software your other applications track, the Kadratis catalog and the names of CVE.org. You can also track the name you type.
- **Developed in house** says that the application is your own: no vulnerability is published under its name. **No longer in house** takes it back.

When you confirm, the version typed on the application is recorded on each of its servers in service that does not have the software yet, or on the application itself when it has no server.

**Identifying the software**: a tracked software without an identifier has no vulnerability looked up. When vulnerabilities are followed, the section then shows three products at most with a close name, from the catalog, CVE.org and the NVD. This search uses no AI and sends nothing outside.

- **Choose** gives the software the identifiers of that product, and the search for its vulnerabilities starts. **Undo**, in the notice, takes them back.
- **Developed in house** says that the application is your own. Kadratis asks you to confirm when versions are recorded, because they are removed.
- When none of them is right, add the [identifiers](#application-identifiers) by hand, or replace the software with **Change**.

**What the section shows**: the name and the publisher of the software, the other applications that track it (**Also tracked by**), and one line per version, with its server, the day it was read (**By hand** for a version you typed), its end of support and its vulnerabilities. An [inventory import](inventory-import.md) keeps the versions up to date.

- **Add a version** records a version on a server, or without a server. The list offers the known versions, newest first. You can also type another number. The cross at the end of a line removes it. When the application leaves a server, its software leaves it too, unless another application deployed there tracks the same software. A server out of service keeps its software.
- **Change** replaces the software, and **Remove** removes it. Both ask you to confirm, because the versions recorded for this application go too. A server shared with another application that tracks the same software keeps its version. After **Remove**, the [inventory import](inventory-import.md) keeps the deployments up to date and tracks software again only once someone chooses it. After **Change**, the next import records the versions on the new software.
- **Include in vulnerability alerts** is on by default. Turn it off to leave this software out of the counts and the emails. See [Alerts](vulnerabilities.md#alerts). This setting applies to every application that tracks the software. When some of them are not visible to you, their number shows under the switch.

The versions then show in the list, in the header, in the properties panel and in the export. When you import a file you exported, these versions stay as they are.

#### Merging the same product { #merge }

When a technology or a utility is the same product as the tracked software, a line says so, for example "UTI-12 Grafana is the same product, on 3 servers." **Merge** brings it into the application. You need `infrastructure:member` and `applications:member`.

Before you confirm, the window shows what the application receives, what it keeps and what is lost. The application keeps its own fields, and the versions, servers and vulnerabilities are put together. **A merge cannot be undone.** See [Merging the same product](utilities.md#merge) for the details.

#### Vulnerabilities to review { #vulnerabilities-to-review }

The **Vulnerabilities** section lists the vulnerabilities still to review on the application, in the alerts. The count next to the title is the number of distinct vulnerabilities to review: click it to open the [Vulnerabilities](vulnerabilities.md) page filtered on the application. One line per software and version:

| Column | What it shows |
|---|---|
| **Software**, **Version** | The software and its exact version, or its version where no number is recorded. With several numbers, the cell shows the first one and how many more: hover to read them. **Version not recorded (potentially concerned)** when no version is named |
| **Servers** | The deployment servers that have this technology and version recorded on themselves. **Declared** when the application declares it and no server has it: click it to open **Technologies**, where you can remove it. **Record on a server** then offers its deployment servers, as in **Technologies** |
| **Crit.**, **High**, **Med.**, **Low**, **N/R** | One column per severity (Critical, High, Medium, Low, Not rated, the full name in a tooltip on the header): the vulnerabilities still to review. A vulnerability rated **None** counts with **Low** |
| **Total** | The distinct vulnerabilities still to review on this line |

When the application has tracked software, or is developed in house, the lines come in two groups: **Of the application** and **Of its technologies**. Choose **All** or **The application only** beside the title.

**See** opens the [Vulnerabilities](vulnerabilities.md) page filtered on the application and the technology. When nothing is left to review, the section says so in one line. Vulnerabilities out of the alerts, such as those of an operating system whose exact version is not recorded, are not counted: a line under the table gives their number, for example "12 vulnerabilities excluded from alerts", and opens the Vulnerabilities page on them. While the first read of a product from the NVD, or the match of a technology just recorded on this application or on one of its deployment servers, is still running, the section says "Searching for vulnerabilities…" and fills in on its own. When the search cannot be completed, the section says so. For an application out of service, the tab says that its vulnerabilities are not counted.

A question mark beside a version means that the exact number is missing and that some vulnerabilities may already be fixed. Click the version to go where you enter it. See [Exact number unknown](vulnerabilities.md#exact-number-unknown).

**Linux packages to update** follows when the application runs on Linux servers whose packages are examined, or has containers: one line per package, with the servers and containers that have it, the version installed and the version to move to. See [Linux packages](vulnerabilities.md#linux-packages).

**Containers** lists the container images of the application. **Add a CycloneDX file** (`applications:member`) adds an image from the list of its components. For an image already there, you choose to replace it or to keep both. Each line gives the image and its tag, its Linux distribution, how many packages were examined, what was not, and the day of the file. The bin at the end of a line deletes the container and what was found in it. See [Containers](vulnerabilities.md#containers).

The section counts direct links only. A technology the **Technologies** section shows through the host of a virtual machine does not count here: it counts on the host. See [What Kadratis counts](vulnerabilities.md#what-kanap-counts). The utilities installed on its servers count on the server.

A user who can read applications without reading the infrastructure still sees this tab, the badge in the header and the list column, for the applications they can read.

#### Vulnerability identifiers { #application-identifiers }

When the application tracks a software, the **Vulnerability identifiers** group holds the CPE identifiers and the CVE.org names of that software. It is folded, and its title says what it holds. Without an identifier, no vulnerability can be looked up: **Add one** opens the group. You need `applications:member` to change it. The software is shared: a change applies to every application that tracks it. See [Vulnerability identifiers](technologies.md#vulnerability-identifiers).

---

### Compliance

The Compliance tab captures data protection and regulatory information.

**What you can edit**:
- **Data class**: confidentiality level (Public, Internal, Confidential, Restricted, or any custom code defined in Settings)
- **Last DR test**: date of the most recent disaster recovery test
- **Contains PII**: whether the application stores personally identifiable information
- **Data residency**: countries where data is stored (multi-select, ISO codes + names)

**Tip**: Data Classes are configurable in **IT Landscape > Settings**. Customize them to match your organization's data classification policy.

### Classification and continuity

The Compliance area also records the application's continuity and classification decisions. Missing values are shown as **Not set**; Kadratis does not substitute a default level.

The tab is organized in four blocks, in the order of a business impact analysis.

**Criticality**:
- **Business criticality** is chosen among the levels defined by your organization. Each option shows the level's definition, typically the interruption the activity can tolerate. The level is a stable reference: renaming a level, changing its definition or reordering the catalog in Settings never moves an application to another level.
- **Cyber criticality** is selected independently. The picker shows each level's description; use the level whose plausible consequences are highest. Do not confuse cyber criticality with the level of risk.

**Data**:
- **Data confidentiality** uses the organization's data-class catalog.
- **Contains personal data** and **Data residency** complete the data picture.
- Personal data, business and cyber criticality, and the hosting of the instances also decide which clauses the contracts linked to the application are expected to hold. See the **Compliance** tab in [Contracts](contracts.md#compliance).

**Continuity and recovery**:
- **Recovery wave** identifies the order in which the application is restored. It does not imply a duration or severity.
- **RTO** is the target time to restore service. **RPO** is the acceptable data-loss duration and may be zero. If the RTO reaches the maximum tolerable downtime defined on the chosen business level, Kadratis shows a warning but keeps both values.
- Under the wave, Kadratis lists the interfaces that link this application to an application planned in a **later** wave ("Exchanges with CRM, planned in V3"), with a link to each interface. Both applications must be up for the flow to work; the recovery plan owner decides. Retired interfaces are ignored, and users with a restricted Business Contributor scope do not see this list.
- **Last recovery test** records the most recent test date. A link opened from this area uses the single existing **Knowledge** section in Overview; it does not create a duplicate record. Older URL links remain available under Relations.

Two discreet hints may appear: data at the highest confidentiality level combined with the lowest cyber criticality, and an application at the most critical business level without a recovery test in the last twelve months. They never block anything.

**Review**:
- **Justification** records the reasoning behind the levels and what the recovery plan relies on.
- The review is a timestamp: **Mark as reviewed** records who reviewed the classification and when. It is available once business criticality, cyber criticality, data confidentiality, recovery wave and the justification are present.
- The review date and reviewer stay visible afterwards. When a classification value, a recovery reference or the data residency changes after the review, the tab shows **Changed since review** and the list shows **Review needed**. Editing the application name or publisher does not affect it. Changing the catalog in Settings never invalidates a review.

---

### Relations

The Relations tab shows what this application is linked to: its budget lines, contracts, projects, requests, tasks and incidents, each in its own table, then its links and files. The technologies are on the [Operations](#operations) tab, the business processes in the [properties panel](#properties-panel). Click a row to open the record. The tab badge counts the linked budget lines, contracts, projects, requests and incidents, and the links and files. Tasks are not counted.

**Components** (only when "Can have child apps" is enabled): a table listing the child applications of this Suite, with their lifecycle and criticality. Click a row to open the child workspace.

**Linked records**, one table each:

| Section | Columns |
|---|---|
| **Budget lines** | Reference (`BL-12`), name, type (OPEX or CAPEX), supplier, and the amount of the current year in your default budget column, in the reporting currency. A dash means the line has no budget for the year |
| **Contracts** | Reference (`CTR-3`), name, supplier, end of the current term, yearly amount in the contract currency, renewal (tacit or manual) |
| **Projects** | Reference (`PRJ-7`), name, status, planned end |
| **Requests** | Reference (`REQ-23`), name, status, desired delivery |
| **Tasks** | Reference (`T-118`), title, status, assignee, due date. Only the tasks linked to this application itself appear, not the tasks of its projects |
| **Incidents** | Reference (`INC-14`), title, severity, status, detection date |

A confidential incident appears only to the people who can see it in the incident register, without its title.

Dates in orange need attention: a contract whose renewal decision is due within your contract decision window, or an open task past its due date. A disabled budget line or contract stays listed with its name greyed out. You only see the sections of the modules you can read.

From two rows on, the budget lines and the contracts end with a total line. The budget line total is in the reporting currency. A line whose currency has no exchange rate for the year shows its amount in its own currency with a small orange mark, and the total leaves it out. A one-line warning under the table names it, for example "Excluding 1 line with no exchange rate: USD 2026." See [Manual rates](currencies.md#manual-rates). Contracts get one total per currency, without the disabled ones.

**Adding and removing links** (`applications:member`): **Add** at the right of a section opens a search. Type a name or a reference and pick a result: the link is saved at once. To remove a link, hover the row and click the cross at its end. Removing a link deletes nothing else. Linking or unlinking an incident also needs `incidents:contributor` and is recorded in the incident's journal. A closed or cancelled incident cannot be linked or unlinked: reopen it first.

**Related**: suggestions of records you may want to link, each with the reason it is suggested:

- contracts and budget lines of the application's supplier;
- budget lines of a linked contract or of a linked project;
- projects that carry a task linked to the application.

Click **Link** to add the suggestion to its section. The section is absent when there is nothing to suggest.

**Also related**: a line under the suggestions counts the assets of the application's deployments, its interfaces and its knowledge documents. Each count opens the matching tab or section.

**Links and files**: the web links of the application (vendor portals, monitoring dashboards, documentation) and its files, one row each with its name, the domain of the link or the size of the file, and the date it was added. Click a link to open it in a new tab, or a file to download it. With `applications:member`:

- **Add link** opens a dialog for a URL and an optional name; the link is saved at once. To change a link, hover its row and click the pencil.
- **Attach file** opens the file chooser. You can also drop files on the section: it is highlighted while you drag.
- To remove a link or a file, hover the row and click the cross. Removing a link shows a message and offers **Undo**, which creates the link again. Deleting a file asks for confirmation first.

---

## Changing the type of an application { #changing-type }

Some records were created as applications when they are really [technologies](technologies.md), such as a database engine or a directory, or [utilities](utilities.md), such as a browser. **Change type**, in the header or above the list, gives them the right type. You need `applications:admin` and `infrastructure:member`.

The versions, the servers and the vulnerabilities with your decisions stay. The owners, contracts, budget lines, projects and documents move to the new record. The deployments and the fields specific to applications are lost, and the application is deleted: **this change cannot be undone**. The window lists all of it before you confirm.

The change is refused when an interface uses the application, when it is a suite that holds applications, or when a contract or budget line you cannot see is linked to it. See [Changing the type](utilities.md#change-type) for the full rules.

---

## Version management

Kadratis offers **two ways to manage application versions**, depending on how your organization handles upgrades:

| Approach | Best for | What happens |
|----------|----------|--------------|
| **Simple** | Most applications | Update the version fields in the properties panel: same record, new version number |
| **Sophisticated** | Major migrations | Use **New version** to create a new application record with lineage tracking. Run old and new versions side by side |

### Simple version tracking (in-place updates)

For most applications (where you upgrade and the old version simply goes away), update **Version**, **Go live**, **End of support** and **Retired date** in the properties panel. The header version chip and the **Go live** metadata reflect what you set. When the application has [tracked software](#tracked-software) with versions, change the version there instead.

This approach keeps everything in a single record. When you upgrade, update the version fields and you're done. The **History** tab keeps the earlier values.

**Use this when**: upgrades happen in place with no overlap: one version replaces another.

### Creating a new version (parallel migrations)

For major application upgrades where you need to run old and new versions in parallel across different environments (e.g., SAP S/4HANA 1909 in Prod while 2023 is in QA), use **New version** in the workspace header.

The wizard has three steps:

1. **Version details**: new application name, version label, **Go live** and **End of support** dates. The name must be free (see [Unique names](#unique-names)), and **End of support** cannot be earlier than **Go live**.
2. **Copy options**: choose what to copy from the source. Defaults shown below.
3. **Interfaces**: pick which interfaces to migrate to the new version.

Check the interface reference and the applications on each side before you confirm. If a selected interface changes, the wizard returns to the copy options. Review your selection again. The interrupted attempt creates no application or interface.

The new version is created as a separate application with:
- A **Proposed** lifecycle (ready to configure before go-live)
- A link to its predecessor (used by the version timeline)
- Copied data based on your selections
- Duplicated interfaces pointing to the new version

Once it is created, a message gives the new version's reference. The two applications then link to each other through **Previous version** and **Next version** in the properties panel.

Classification and continuity values are copied, but the new version starts with a reset review and no copied last recovery test.

### What gets copied

| Option | Default |
|--------|---------|
| Owners (business and IT) | On |
| Companies | On |
| Departments | On |
| Data residency | On |
| Links | On |
| Support contacts | On |
| Budget lines (OPEX + CAPEX, paired) | On |
| Contracts | On |
| Deployments | Off |
| Interface instances | Off (only available when Deployments is selected) |

**Always copied**: the description, the business processes, the access methods, the **External facing**, **Data integration / ETL** and **Can have child apps** boxes, and the user count entered by hand. The new version also keeps the same [tracked software](#tracked-software), without its versions, or the **Developed in house** mark.

**Not copied** (must be set up fresh): suite membership, attachments, the source's dates, the last recovery test, the classification review and server assignments. The wizard lists them.

### Interface migration

The wizard lists interfaces that use this application as a source, target or middleware, or to run a job. Select the interfaces to copy. Each copy points to the new version and includes its flows, mapping rules, owners, companies, key identifiers, links, data residency and specification (text and images). An empty interface ID stays empty. The copies start with a **Proposed** lifecycle. The original interfaces stay linked to the old version.

**Copying deployments**: the copied deployments keep their names. With **Companies** copied too, they keep their companies. Without it, each copy is shared. When two deployments of an environment and a name differ only by their companies, the copy is refused: copy the companies of the application with them.

**Copying the interface instances**. Select both **Deployments** and **Interface instances** to copy the instances of each selected interface whole, with every flow along the path. This holds for a source, target or middleware application. Each instance keeps its name, environment, companies, exclusions and network links. It uses the same [jobs](interfaces.md#jobs) as the original. A job that runs on the versioned application is replaced by the job of the same name on the new deployment, created with the same settings if there is none. These settings still describe the previous version: review them for the new one. The copied instances and all their flows start as **Proposed**. The flows on the versioned application move to its new deployments. The other deployments stay as they are. An interface that uses the application only to run a job appears in the wizard only when you copy the instances. When a selected interface or one of its instances is restricted to a company, copy **Companies** too. Without it, the copy is refused.

Each copy has its own statuses and network links. A change to a job that both interfaces use applies to both.

**Tip**: Use this when upgrading your ERP or ETL: migrate the critical interfaces and optionally copy the instances to get a head start on environment configuration.

---

## Copying applications

There are two ways to copy an application in Kadratis:

### Copy item (from the Applications grid)

Use this when you want to create an independent duplicate of an application, typically to create a similar application entry without version lineage.

1. Select an application in the grid
2. Click **Copy item**
3. The system creates a copy named after the source, with a suffix in the language of your screen: "CRM (copy)", "CRM (copie)" in French. When that name is taken, the copy is numbered: "CRM (copy 2)", then "CRM (copy 3)"
4. You're navigated to the new application to make changes

**What gets copied**: All core fields (except last DR test date), including classification and continuity values, owners, companies, departments, suites, OPEX/CAPEX lines, contracts, links, data residency, and support contacts. The copied application's review is reset. The copy keeps the same [tracked software](#tracked-software), or the **Developed in house** mark.

**What does NOT get copied**: Deployments, interfaces, server assignments, attachments, version fields (version, go-live date, end of support).

### Comparison: Copy item vs New version

| Aspect | Copy item | New version |
|--------|-----------|-------------------|
| **Purpose** | Independent duplicate | Versioned successor with lineage |
| **User options** | None (automatic) | 3-step wizard |
| **Lineage** | No predecessor link | Sets predecessor |
| **Lifecycle** | Preserved | Reset to Proposed |
| **Name** | "(copy)" suffix, numbered when taken | User-specified, must be free |

**Relations**:

| Relation | Copy item | New version |
|----------|-----------|--------------------|
| Owners (business and IT) | Yes | Optional (default: yes) |
| Companies | Yes | Optional (default: yes) |
| Departments | Yes | Optional (default: yes) |
| Data residency | Yes | Optional (default: yes) |
| Links | Yes | Optional (default: yes) |
| Support contacts | Yes | Optional (default: yes) |
| Business processes | No | Yes |
| Suites (membership) | Yes | No |
| OPEX lines | Yes | Optional (default: yes) |
| CAPEX lines | Yes | Optional (default: yes) |
| Contracts | Yes | Optional (default: yes) |
| Deployments | No | Optional (default: no) |
| Interface instances | No | Optional (default: no) |
| Interfaces | No | User-selected |
| Server assignments | No | No |
| Attachments | No | No |

**Core fields**:

| Field | Copy item | New version |
|-------|-----------|--------------------|
| Description | Yes | Yes |
| Access methods | Yes | Yes |
| ETL enabled | Yes | Yes |
| Support notes | Yes | Yes |
| Last DR test | No | No |
| Version fields | No | User-specified |
| Users override | Yes | Yes |
| Users year | Yes | Reset to current year |

---

## CSV import/export

Maintain your application inventory at scale using import and export. This feature supports bulk operations for initial data loading, periodic updates from external systems, and data extraction for reporting.

### Accessing CSV features

From the Applications list:
- **Export**: Download applications to a CSV file or an Excel workbook
- **Import**: Upload a CSV file or an Excel workbook to create or update applications
- **Download Template** (from inside the import dialog): Get a blank CSV with correct headers
- **Download an example** (from inside the import dialog): an Excel workbook of sample applications, with what each column takes. See [Example files](csv-files.md#example-files)

**Permissions required**: `applications:admin` for import/export operations.

### Export options { #export-options }

**What the file holds**: the applications the list shows. The export follows the column filters, the quick search and the **Show** choice (**My apps**, **My team's apps** or **All apps**). The dialog says how many applications the file will hold. Without a **Lifecycle** filter, retired applications are left out, as in the list. The rows keep the order of the list.

**Format**: **CSV** or **Excel (.xlsx)**, chosen in the dialog and remembered in your browser. The workbook holds the same columns as the CSV on one sheet, with numbers and dates as values Excel can sort and filter. The import reads either; in a workbook, it reads the first sheet. See [CSV and Excel files](csv-files.md).

**Columns**: the full export starts with `id` and the reference (`APP-12`), then the columns follow the workspace, tab by tab. Their titles are in the language of your screen, and the import reads them in any language. The import ignores the reference.

**Language of the values**: catalog values (category, lifecycle, criticality, cyber criticality, recovery wave, data class, access methods) and the status are written as the screen shows them, in the language of your screen: `Active` in English, `Actif` in French. A name your organization gave a value in **IT Landscape > Settings** stays as it is.

**Presets**:

| Preset | Description |
|--------|-------------|
| **Full export (for reimport)** | All fields, including calculated values. This is the default. |
| **Data enrichment** | Only fields you can edit and import again. |
| **Companies and deployments (read only)** | Reference, application, companies, departments and deployments. The file shows **Whole group** and names such as **Prod (Europe) · North, South**. The import rejects this copy. |

In files for reimport, `__ALL__` means the whole group. The help icon beside **Download template** shows how to enter [deployments](#csv-deployments). If a company or department is unknown, the report gives its name and the row to correct.

**Template export**: Downloads headers only, useful for preparing import files with the correct structure. The template includes all importable fields, with the column titles of the export in the language of your screen. See [CSV and Excel files](csv-files.md).

**Custom selection**: Choose specific fields to include in your export.

### Import workflow

1. **Prepare your file**: a CSV file or an Excel workbook (`.xlsx`). Save a CSV file as UTF-8. Commas or semicolons both work, and so does a file Excel saved as plain CSV (Windows-1252). Download a template to ensure correct headers. The separator, amounts, dates and yes or no of each language are in [CSV and Excel files](csv-files.md).

2. **Choose import settings**:
   - **Operation**:
     - `Upsert` (default): Create new applications or update existing ones
     - `Update only`: Only modify existing applications, skip new ones
     - `Insert only`: Only create new applications, skip existing ones

     The operation applies to the owners and the data residency too: a row the operation skips leaves them as they are.

   An empty cell keeps the stored value, and `-` clears it. See [Empty cells and `-`](csv-files.md#empty-cells-and-clearing) and [Matching and updates](#matching-and-updates).

3. **Validate first**: Click **Preflight** to validate your file without making changes. Review errors and warnings.

4. **Apply changes**: If validation passes, click **Import** to commit changes.

### Row checks

The preflight check applies the same rules as the workspace. A row is refused when:

- its name is longer than 200 characters, or another application already has it (see [Unique names](#unique-names));
- its name matches two existing applications: add the `id` column to choose one;
- its category or lifecycle matches no code or name of the catalog;
- an owner email matches no user;
- a company or a department is unknown or disabled, a department belongs to a company the row does not choose, or a department name is ambiguous (see [Companies and departments](#csv-companies-and-departments));
- removing a company would change interfaces or deployments of the application (see [Removing a company](#removing-a-company));
- its **Deployments** cell cannot be read, or names a company the row does not choose (see [Deployments](#csv-deployments));
- its **End of support** or **Retired date** is earlier than its **Go live**;
- `is_suite` is `no` for a suite that still has applications in it.

A file with one refused row loads nothing. See [CSV and Excel files](csv-files.md).

### Field reference

The import reads the technical names below as well as the column titles of the template.

**Overview fields**:

| CSV Column | Description | Required | Notes |
|------------|-------------|----------|-------|
| `id` | Application UUID | No | For updates; leave blank for new applications |
| `name` | Application name | Yes | Up to 200 characters. Used to match existing applications |
| `description` | What the application does | No | The description of the **Overview** tab. A text the description already holds changes nothing |
| `category` | Primary purpose | No | Accepts code or label from Settings. An unknown value refuses the row |
| `supplier_name` | Vendor name | No | Must match existing supplier |
| `editor` | Software publisher | No | Free text (e.g., Microsoft, SAP) |
| `criticality` | Business criticality | No | Accepts code or label from Settings; `-` clears it |
| `lifecycle` | Current status | No | Accepts code or label from Settings. An unknown value refuses the row |
| `is_suite` | Can have child apps | No | `yes` or `no` |

**Version fields**:

| CSV Column | Description | Notes |
|------------|-------------|-------|
| `version` | Current version | Free text. The export gives the versions of the [tracked software](#tracked-software) when it has some |
| `go_live_date` | When version went live | Date format: YYYY-MM-DD |
| `end_of_support_date` | Vendor support end date | Date format: YYYY-MM-DD |
| `retired_date` | Decommission date | Date format: YYYY-MM-DD |

**Technical fields**:

| CSV Column | Description | Notes |
|------------|-------------|-------|
| `access_methods` | How users access | Comma-separated codes or labels from Settings (e.g., `web,mobile,vdi`) |
| `external_facing` | Internet accessible | `yes` or `no` |
| `etl_enabled` | Data integration | `yes` or `no` |
| `support_notes` | Support information | Free text |
| `licensing` | License terms | Free text |
| `notes` | Internal notes | Free text |

**Compliance fields**:

| CSV Column | Description | Notes |
|------------|-------------|-------|
| `data_class` | Data classification | Accepts code or label from Settings |
| `last_dr_test` | Last DR test date | Date format: YYYY-MM-DD |
| `contains_pii` | Stores personal data | `yes` or `no` |
| `data_residency` | Data storage countries | ISO country codes, comma-separated (e.g., `FR,DE`). A filled cell replaces the stored countries, and `-` clears them |

**Classification fields**:

| CSV Column | Description | Notes |
|------------|-------------|-------|
| `criticality` | Business criticality level | Tenant catalog code or unambiguous label |
| `cyber_criticality` | Cyber consequence level | Tenant catalog code or unambiguous label |
| `recovery_wave` | Recovery order | Tenant catalog code or unambiguous label |
| `rto_minutes` / `rpo_minutes` | Recovery objectives | Whole minutes; RPO may be zero |
| `classification_justification` | Classification reasoning | Free text |

`-` clears the criticality, the cyber criticality, the data class, the recovery wave, the RTO, the RPO, the justification and the last DR test. `contains_pii` cannot be cleared: `-` there refuses the row. A file that still uses `__CLEAR__` works: it reads as `-`.

**Owner fields**:

| CSV Column | Description | Notes |
|------------|-------------|-------|
| `business_owner_email_1`, `business_owner_email_2`, ... | Business owner emails | Must match an existing user's email. An unknown email refuses the row |
| `it_owner_email_1`, `it_owner_email_2`, ... | IT owner emails | Must match an existing user's email. An unknown email refuses the row |

The owners of each type follow their own cells. When all the cells of a type are empty, the application keeps its owners of that type. Emails in the cells are the whole list of that type and replace the stored owners. `-` alone empties the type. A `-` next to emails adds nothing.

#### Companies and departments { #csv-companies-and-departments }

| CSV Column | Description | Notes |
|------------|-------------|-------|
| `companies` | Companies that use the application | Names or references (`COMP-4`), separated by `;`. `__ALL__` stands for the whole group, in every language |
| `departments` | Departments chosen | Names or references (`DEPT-2`), separated by `;`. A name that several companies use is written `Department · Company` |

An empty cell keeps the stored value. A new application with an empty **Companies** cell is used by the whole group. `-` empties **Departments**. In **Companies**, `-` is refused for an existing application: name a company, or write `__ALL__`. When the **Companies** cell changes and the **Departments** cell is empty, the departments of the companies kept stay, and those of the companies removed go. The export writes each department with its company when the application has several companies. In a name, `\` keeps the next character as text: write `\;` for a `;` and `\\` for a `\`, as the export does.

#### Deployments { #csv-deployments }

| CSV Column | Description | Notes |
|------------|-------------|-------|
| `deployments` | The deployments of the application | One entry per deployment, separated by `; `. See below |

Each entry is written `environment/name:Company 1|Company 2`:

- the environment is its code: `prod`, `pre_prod`, `qa`, `test`, `dev` or `sandbox`;
- `/` and a name are optional. A name holds up to 200 characters;
- `:` and the companies are optional. Companies are separated by `|`, by name (upper and lower case aside) or by reference (`COMP-4`). Without companies, the deployment is shared;
- in the name of a deployment or of a company, `\` keeps the next character as text: write `\;`, `\:`, `\/`, `\|` and `\\` for these characters, for example `prod/EU\:West:Company A`.

For example, `prod:Company A; prod:Company B; prod/Group; qa` gives two productions reserved for one company each, a shared production named "Group", and a shared QA deployment. The export writes production first, with these characters escaped, so that any name imports back as it is.

On import:

- An entry that matches a deployment by its environment, name and companies changes nothing.
- Otherwise, an entry with companies gives them to the one deployment of that environment and name that no other entry of the cell names. With no such deployment, the entry creates one.
- An entry without companies is a shared deployment, created when it does not exist. It never makes shared a deployment that names companies. To add a shared deployment beside such a deployment, write that deployment in the cell too, with its companies.
- The import never deletes a deployment. An empty cell keeps the deployments, and `-` is refused.

The companies of an entry must be companies of the application once the row is written: name them in `companies` first. The row is refused when an entry cannot be read or is written twice, when an environment or a company is unknown, when an entry could change several deployments (write each deployment with its companies, or give them names), when an entry without companies would make shared a deployment that names companies, when a name is too long, and when a deployment would stop serving a company that interface instances depend on (a shared deployment given companies included). An export imported back as it is changes nothing.

**Export-only fields** (included in Full Export but not importable):

| CSV Column | Description |
|------------|-------------|
| `status` | Enabled or disabled, in the language of your screen. Change it on the application itself |
| `users_mode` | User count method (`manual`, `it_users`, `headcount`) |
| `users_year` | Reference year for user calculations |
| `users_override` | Manual user count override |
| `created_at` | Record creation timestamp |
| `updated_at` | Last modification timestamp |
| `vulnerabilities_to_review` | Vulnerabilities still to review, as the list column counts them. Empty for a disabled application |
| `severe_vulnerabilities` | Of those, the critical or high ones. Empty for a disabled application |

The two vulnerability columns are left out when vulnerabilities are not followed. The import ignores them.

### Label and code acceptance

For fields configured in **IT Landscape > Settings**, you can use either the internal code or the display label:

| Field | Example codes | Example labels |
|-------|---------------|----------------|
| Category | `lob`, `productivity`, `security` | `Line-of-business`, `Productivity`, `Security` |
| Lifecycle | `active`, `proposed`, `deprecated` | `Active`, `Proposed`, `Deprecated` |
| Data Class | `public`, `internal`, `confidential` | `Public`, `Internal`, `Confidential` |

The system automatically normalizes values during import, so `Line-of-business`, `line-of-business`, and `lob` all resolve to the same category. The labels the screen shows are accepted in English, French, German and Spanish: `Active`, `Actif`, `Aktiv` and `Activo` all name the same lifecycle. A file exported in one language therefore imports in another.

A category, a lifecycle or an access method with **Stop offering** ticked is refused on a row whose application does not already have it. The row error lists the values allowed.

### Matching and updates

Applications are matched by **name**, ignoring upper and lower case and extra spaces. See [Names of records](csv-files.md#names-of-records). When a match is found, an empty cell keeps the stored value, and `-` clears it. Columns left out of the file keep their values. The name, the `id`, the lifecycle, the category, `is_suite`, `external_facing`, `etl_enabled`, `contains_pii` and other required fields cannot be cleared: `-` there refuses the row, and the message names the column. A new application gets the default values.

If you include the `id` column with a valid UUID, matching uses ID first, then falls back to name. When two existing applications share the name of a row, the row is refused: add the `id` column to choose one.

A row matched by `id` with a different name renames the application. The new name must be free. The title of the application's description document follows the new name.

**Publisher and supplier**: a row with a publisher (`editor`) and no supplier is linked to the supplier of that name, when there is one. The check lists this match with the other matched values, and **Undo** removes it. An application that already has a supplier keeps it. `-` in `supplier_name` removes the supplier, and the publisher then links none. The publisher stays as written. Without the right to read suppliers, the publisher links no supplier.

### Rows like an existing application { #lookalike-applications }

A row that would create an application is left out by default when it looks like an existing application. This keeps an application from being created twice under a slightly different name. A row looks like an application in two cases:

- the same name, accents aside: `Gestion des depenses` and `Gestion des dépenses`
- a close name, with the same supplier or the same publisher

A row that finds an application by its name still updates it, as before. Rows of the same file are not compared with each other. Two rows with the same name are refused as duplicates, a row left out included.

The check lists these rows under **Looks like an existing application**, with the application each one looks like. Point at a row to see why it was found. For each row, choose:

- **Leave out**: the row is not imported. This is the default.
- **Create anyway**: the row becomes a new application.
- **Update APP-12**: the row updates the application it looks like, owners and data residency included. The application keeps its name. Point at the row to see which columns change. "Nothing changes on APP-12" means the file changes none of its values.

**Create all anyway**, **Update all** and **Leave all out**, above the list, apply to every row. A choice made on a row afterwards changes that row only. Each choice checks the file again. With **Add new only** (the `Insert only` operation), the update is not offered.

The import follows the choice made at the check. When the situation of a row changed since then, the row is refused and nothing is imported:

- APP-12 changed (its values, owners or data residency), for a row that updates it: "APP-12 changed since the check."
- APP-12 was deleted, for a row that updates it: "The application chosen at the check no longer exists."
- another application took the name of a row set to be created or to update an application: "APP-15 took this name after the check." A row left out stays left out, and the rest of the file is imported.
- a row the check would have created now looks like an application created since: "The row looks like APP-16 since the check."

The dialog goes back to the check, with the refused row in error. Choose again for that row: the new check reads the applications as they are now.

### Limitations

- **Deployments: environment, name and companies only**: the other fields of a deployment (lifecycle, base URL, SSO, MFA, notes) are set in the **Deployments** tab
- **Server assignments excluded**: Server bindings must be set up in the Deployments tab
- **Interfaces excluded**: Integration definitions are not part of the import and export
- **Maximum 4 owners per type**: Up to 4 business owners and 4 IT owners can be imported/exported
- **User count fields are export-only**: `users_mode`, `users_year` and `users_override` are managed in the workspace
- **Status is export-only**: Enable or disable an application in its workspace

### Troubleshooting

**"File isn't properly formatted" error**: This usually indicates an encoding issue. Ensure your CSV is saved as **UTF-8**:

- **In LibreOffice**: When opening a CSV, select `UTF-8` in the Character set dropdown (not "Japanese (Macintosh)" or other encodings). When saving, check "Edit filter settings" and choose UTF-8.
- **In Excel**: Save As > CSV UTF-8 (Comma delimited).
- **General tip**: If you see garbled characters (`?¿`, `ï»¿`) at the start of your file, the encoding is incorrect.

### Example CSV

```csv
name;category;supplier_name;criticality;lifecycle;go_live_date;external_facing
Salesforce CRM;Line-of-business;Salesforce Inc;Critical;Active;2020-01-15;true
Microsoft 365;Productivity;Microsoft;high;active;2019-06-01;false
Custom ERP;lob;;Moderate;Active;2018-03-20;false
```

---

## Ask the assistant

[Kad](ai-assistant.md) reads the version, go-live date, end of support date and retirement date of each application. It filters, sorts and groups the applications by these dates. Its list keeps the retired applications, while the [End of support](end-of-support.md) report keeps only those in service.

Kad reads the [tracked software](#tracked-software) of an application, with its versions and its vulnerabilities. In a preview that you approve, it chooses this software, stops tracking it, says that the application is developed in house, or changes its versions and its alerts. Replacing the software or stopping the tracking cannot be undone, because its versions are removed. With your approval, it also merges a technology or a utility that is the same product. This cannot be undone either.

Kad also declares a technology on an application, or removes it, with its version, its exact version and, if you ask, on the application's deployment servers. This needs the right to read applications and the Member level on infrastructure. A Business Contributor does it only on the applications they take part in. Kad does not link an operating system: set it on the server's page. Every change comes as a preview that you approve. When you ask Kad to undo it, it puts back exactly what it changed. A version created along the way stays on the technology.

Kad reads the companies and departments of an application and changes them, each change as a preview that you approve. It can also choose **Whole group**. Removing a company from an application of the whole group keeps the others. Kad never removes the last company: tell it which company replaces it. When removing a company changes interfaces or deployments, its preview lists the interfaces and deployments that lose the company, those deleted and the flows removed from interface instances. Approving it removes them as the window of [Removing a company](#removing-a-company) does. Such a change cannot be undone: add the company back with a new preview.

Kad sets the category, the lifecycle and the access methods of an application by their name or their code. It refuses a value no longer offered, unless the application already has it, and lists the values allowed.

With the Member level on applications, Kad creates, changes and deletes a deployment, with the fields of the **Deployments** tab, its name and its companies included, one deployment per preview. The preview names the deployment by its label and shows each field it changes. You can name a deployment as you would say it, for example "the production of Company A": Kad takes, among the deployments of that environment that serve the company, the one with the fewest companies. When several are tied, Kad lists them and asks which one. It refuses a deployment with the same environment, companies and name as another. Deleting a deployment that serves companies, or removing its last company, deletes it with its server assignments and its interface flows: the preview counts them, and the change cannot be undone. A shared deployment that servers or interface instances still use is not deleted: Kad says what to remove first. Naming companies needs the right to read companies. When a deployment stops serving a company that interface instances depend on (a shared deployment given companies included), the preview lists the flows removed, and the change cannot be undone. To add a server, Kad names its deployment the same way.

Ask, for example: "Add PostgreSQL 16 to CheeseTrack and its servers", "Remove PostgreSQL 14 from CheeseTrack", "Which applications reach their end of support in the next six months?" or "Which applications declare PostgreSQL 14?"

---

## Tips

- **Start with critical apps**: Document your business-critical applications first, then work down the criticality levels.
- **Use Suites for grouping**: Enable "Can have child apps" in the Operations tab to mark an application as a Suite that groups related components (e.g., SAP modules under an SAP Suite).
- **Link to spend early**: Connect OPEX, CAPEX and contracts in the Relations tab to see the full cost picture for each application.
- **Keep deployments current**: The Deployments tab drives the environment chips in the list. Keep it updated for accurate visibility.
- **Say who uses each application**: Choose its companies and departments in the properties panel. The user count is then derived automatically and used in reports.
- **Leverage category filtering**: Use the Category column filter to focus on specific application types (e.g., show only Line-of-business apps, or exclude Productivity tools).
- **Attach knowledge early**: Link runbooks and architecture documents from the Overview tab so the team knows where to look during incidents.
- **Link tasks from either side**: Add a task from Relations > Tasks, or set the App / Service field on the task itself; both show the same link.
