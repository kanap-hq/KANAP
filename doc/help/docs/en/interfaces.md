# Interfaces

Interfaces document the logical data flows between your applications. Each interface represents a business integration (the "why" and "what" of data exchange), independent of how it is technically implemented. The workspace lets you describe the interface, define the legs that move data through your landscape, run it in each environment through its instances, capture the field-level mapping rules, and link related interfaces, documents, and attachments.

## Getting started

Navigate to **IT Landscape > Interfaces** to see your integration registry. Click **Add interface** to create a new entry, or open an existing one to edit it.

**Add interface** opens the interface page on the **Flow** tab, where its required fields are:

- The title: a descriptive name for the integration
- **Source application** and **Target application**, on the **Flow** tab
- **Data category**, in the properties panel: the type of data being transferred

You can fill them in any order. Nothing is saved until all four are filled. As soon as they are, Kadratis creates the interface with everything the draft holds and assigns its reference (`INT-4`). The page moves to the interface, and **Environments**, **Data mapping**, **Relations** and **History** open.

**Tip**: Set the **Route type** early. It controls which legs are generated automatically and what shows up on the Flow and Environments tabs.

### Creating or cancelling { #cancelling-a-creation }

While the interface is being created, its header shows **Create** and **Cancel**. They stay until you leave the interface. **Ctrl+S** works like the button shown.

- **Create** writes the interface when the draft is complete and leaves it open. If something is still missing, an empty title shows its message, the label of each missing field turns red with an alert icon, and the title or the first missing field gets the focus
- Once the interface is created, **Create** becomes **Done**. **Done** saves what you are still typing and takes you back to where you started
- **Cancel** deletes the interface. If you added anything after it was created, a confirmation lists what will be deleted. You can cancel your own creation without the right to delete interfaces
- Once another person has changed it, or another record is linked to it, **Cancel** is refused

Leaving the interface another way (the menu, the back arrow) keeps it: it is complete.

Before the interface is created, **Cancel**, the back arrow, or Escape on the title leaves without saving. When the draft holds something, a confirmation asks before it is discarded. A link in the menu asks the same.

---

## Working with the list

The Interfaces grid shows your integration registry at a glance.

**Default columns**:

- **Reference**: The reference Kadratis assigns (`INT-4`)
- **Name**: Interface name
- **Environments**: Coloured dots for the environments where the interface has an instance (e.g., PROD, QA, DEV)
- **Source App** and **Target App**: The connected applications
- **Route type** shows whether the route is **Direct** or **Via middleware**.
- **Middleware** lists the applications on the route in alphabetical order.
- **Pattern** and **Format** show the values used across all legs. Hover over the cell to see the full list.
- **Companies**: The companies of the interface (see [Companies of an interface](#companies-of-an-interface))
- **Lifecycle**: Current status
- **Criticality**: Business importance
- **Created**: When the record was created

**Additional columns** (via column chooser):

- **Business process**: Linked business process
- **Interface code**: Your own short code, when set
- **Data category**: Type of data being transferred
- **Contains PII**: Whether the interface handles personal data
- **Restricted to**: The companies the interface is restricted to, when it is
- **Company outside the applications**: **Yes** when the restriction names a company of neither application
- **Env coverage**: Number of environments where the interface has an instance
- **Bindings**: Number of bindings of its instances
- **Instances**: Number of its instances
- **Half-interfaces**: Number of [half-interfaces](#half-interfaces) its legs use

The **Environments** dots and the four counts reflect the filters in the **Instances** menu. Hover over a count heading for details or click it to sort.

**Filtering**:

- Quick search by name, reference, interface code or business purpose
- Column filters on the text columns
- In **Middleware**, select one or more applications. Each interface that uses any of them appears once. The application reference (`APP-7`) distinguishes identical names. Select **No middleware** to find interfaces with no middleware assigned. Combine this filter with **Route type** to narrow the results.
- Select one or more values in **Pattern** or **Format**. Any selected value matches. Combining REST and XML finds interfaces that use both, even on different legs. Each interface appears once.
- **Companies** and **Restricted to** filter by company. **None** finds the interfaces without a company
- **Company outside the applications** filters on **Yes** to find the restrictions to review
- **Lifecycle**, **Criticality**, **Business process**, **Data category** and **Contains PII** use checkbox filters, so you can pick several values at once. The **Criticality** filter also offers **(Blank)** for interfaces without a criticality

Use **Instances** above the grid to filter interfaces by their [instances](#instances). The button shows the number of active filters. Click the cross to clear them.

- **Instance environment**: the environment of the instance (**All** by default)
- **Uses a deployment in**: an environment where a binding of the instance has a deployment (**Any** by default)
- **Uses another environment than its own**: an instance with a deployment outside its environment, such as a QA instance that reads a production source
- **Crosses environments**: an instance with a binding whose two deployments are in different environments

All selected conditions must apply to the same instance. For example, choose **QA** under **Instance environment** and **Production** under **Uses a deployment in** to find tests that use production systems. An interface with a separate production instance only appears if its QA instance also uses production. The same menu filters the [Interface Map](interface-map.md) and the **Legs** tab of a middleware application.

**Sorting**:

- **Criticality** sorts by severity, in the order of the levels in [Classifications and continuity](it-ops-settings.md#classifications-and-continuity). Interfaces without a value come last

**Actions**:

- **Add interface**: Create a new interface (requires `applications:member`)
- **Duplicate interface**: Create a copy of a selected interface (requires `applications:member`). Select exactly one row to enable this action. A dialog lets you choose whether to copy environment bindings, and whether to make the copy for one company (see [Copying interfaces](#copying-interfaces) below).
- **Delete**: Remove selected interfaces (requires `applications:admin`). Before the confirmation, the window lists the interfaces that have bindings as kept, with their count of bindings. Check **Also delete related bindings** to delete them with their bindings; their connections stay. The message then names the interfaces deleted and those kept, with the reason.
- **Import** and **Export**: read and write the [interface file](#the-interface-file)

### By half-interface

Choose **By half-interface** above the grid to group the results by shared leg. Expand a group to see the interfaces that use it. **Without half-interface** groups the others. Choose **By interface** to return to the list. Both views use the same search, column filters and **Instances** menu.

**See the N in the list** goes back to the list, filtered on that half-interface. The filter shows as a chip (**Half-interface:** and its name) with a button to clear it. An interface opened from a group keeps the group: the previous and next arrows of the interface page walk through it.

---

## The interface file { #the-interface-file }

The interface file is a CSV file or a single-sheet Excel workbook. Each row describes an interface, a leg, a half-interface, a shared configuration, an instance, a binding or a link to a network connection. The `row_type` column identifies the type. The column names stay in English in all languages. The file uses codes for values from your settings lists.

Use **Export** with Reader access to Applications to download the results in CSV or Excel. The export respects the search, column filters, **Instances** menu and half-interface filter. It includes legs, instances, bindings, half-interfaces and shared configurations. Network links require read access to Infrastructure. A message tells you if they were omitted.

With Member access to Applications, click **Import** and choose a file or drop it in **Import the interface file**. Files with network links also require read access to Infrastructure.

1. Review the report. It lists records to create or update and explains any rejected rows. **To confirm** flags bindings that use a deployment outside their instance environment. It also shows how many other interfaces a change to a half-interface or shared configuration affects.
2. Click **Load** or, if the report lists changes to confirm, **Confirm and load**.

Import up to 100 interfaces per file. One rejected row prevents the entire import. Loading the same data twice creates no duplicates. Records omitted from the file stay in place. If the data changes after the check, review the updated report before loading again.

Export a few interfaces to use as a template.

---

## The Interfaces workspace

Click any row to open the workspace. Its six tabs include **History**, where you can review [record changes](record-history.md). Edit the name in the header and the interface properties in the right panel.

**Values no longer offered**: The data category, the lifecycle, the criticality, the data class, and the status and the authentication mode of a binding list the values still offered in [IT Landscape Settings](it-ops-settings.md). A value with **Stop offering** ticked stays on the interfaces and bindings that already have it, which keep it when they are saved. The others cannot take it, on this page or through Kad. On the **Flow** tab, a trigger, a pattern or a format no longer offered stays available while a leg of the interface has it.

The header carries **View in map**, **Create a series** (see [Creating a series](#creating-a-series)) and **Delete**, a trash icon with its name in a tooltip (`applications:admin`). The confirmation uses the same check as **Delete**. It says this cannot be undone. When the interface has bindings, it explains them and offers **Also delete related bindings**: the delete is available once that option is checked, the bindings go with the interface, and the connections stay. The list opens again afterwards.

### Interface properties (side panel)

The side panel stays visible across every tab. Click its **Properties** tab to collapse or expand it. Drag its left edge to widen it; a double-click on that edge brings back its usual width, and your browser remembers the width you chose. It holds three groups of fields:

**Identification**:

- **Reference**: Assigned by Kadratis, read-only
- **Interface code**: Your own short code
- **Companies**: The companies the interface serves. See [Companies of an interface](#companies-of-an-interface)
- **Business process**: Link to a business process from master data
- **Lifecycle**
- **Created on** and **Updated on**: Read-only dates

**Team**:

- **Business owners**: Business stakeholders accountable for the integration
- **IT owners**: Technical team members responsible for maintenance

**Data and compliance**:

- **Criticality**: Business importance
- **Data category** (required): The kind of data being transferred
- **Data class**: Sensitivity level
- **Contains PII**: When switched on, a **PII description** field appears so you can detail what PII is included
- **Data residency**: Countries where the data flows

Field changes in the side panel are saved automatically, so you can update properties from any tab without switching context. The source and target applications, the route type and the middleware are set on the Flow tab.

### Companies of an interface { #companies-of-an-interface }

Kadratis computes the companies of an interface from its two applications (see [Applications](applications.md#properties-panel)):

- the companies that the source and the target have in common;
- with no company in common, the companies of both.

For example, SAP used by A, B and C sending to Salesforce used by A and B serves A and B. An application of A sending to an application of B serves A and B. The companies follow the changes of the two applications. The **Companies** field then has **Automatic** ticked, followed by these companies. It is ticked by default.

**Restricting an interface**: when the same two applications exchange different data for each company, create one interface per company and tick its companies in the **Companies** field. Ticking a company unticks **Automatic** and restricts the interface to the companies ticked. The field offers only the companies of the source and of the target. Tick **Automatic** again, or untick the last company, to go back to the computed companies. Changing the source or the target is refused when the restriction names a company of neither new application.

When the data is the same and only the deployments differ by company, keep one interface and give it one [instance](#instances) per company instead.

A company of the restriction that is no longer a company of the source or of the target carries a warning icon. Untick it to remove it. The **Company outside the applications** filter of the list finds these interfaces.

When a company is removed from an application, the interfaces restricted to it lose it, or are deleted when it was their only company. The application's page lists them before anything is saved. See [Removing a company](applications.md#removing-a-company).

**Companies and bindings**: a binding links deployments that serve a company of its instance: the companies the instance is restricted to, or else the companies of the interface (see [Environments](#environments)). Changing the companies of the interface can leave a binding whose deployment serves none of them, or an instance restricted to a company the interface no longer has. Such a binding is deleted, and an instance loses that company. A window lists them before anything is saved, with the legs left without a binding and the connections that lose their interface. It refuses a change that would leave the restriction of an instance empty. See [Removing a company](applications.md#removing-a-company).

---

### Overview

The Overview tab holds the **Specification**, a managed rich-text document where you describe the interface end to end: business context, scope, contract, examples. It is the primary narrative document for the interface.

**Tip**: Use this tab as your single source of truth for prose. Mapping rules and technical legs live in the dedicated tabs below; keep this document focused on intent, scope, and the human-readable summary.

---

### Flow

The Flow tab sets the route of the interface, then the shared **legs** that make it up.

**Logical flow**:

- **Source application** and **Target application** (required)
- **Route type**: Direct or Via middleware
- **Middleware applications**: Only shown when the route type is Via middleware. The list is restricted to applications flagged as ETL/middleware.

**Leg template**: Legs describe what each step does in general (the same definition applies across every environment). For each leg you can edit:

- **Leg type**: Extract, Transform, Load, or Direct (set automatically based on the integration route)
- **From -> To**: Which role handles each step (Source app, Target app, or Middleware)
- **Trigger type**: What initiates this leg (e.g., scheduled, event-driven, manual)
- **Pattern**: The integration pattern (e.g., batch, real-time, pub/sub)
- **Format**: The data format (e.g., JSON, XML, CSV, flat file)
- **Job name**: An optional default job or process name

If no legs appear yet, select the source and target applications. Legs are generated from the **Source application**, **Target application** and **Route type**.

#### Changing the route { #changing-the-route }

When you change the route type, source, target or middleware, you may see a preview. Kadratis requires confirmation whenever the change removes an instance or binding, or affects a mapping rule tied to a leg that disappears. The preview shows the following details.

- the instances and bindings removed, or **Nothing is removed. The instances and their bindings stay.**
- the network connections left without any interface link
- the legs replaced by those of the new route, with their trigger type, pattern, format and job name
- the mapping rules limited to a leg that disappears. Choose a leg of the new route for each one, or **Remove the rule**. **For every rule without a choice** and **Apply** set the same choice for all the others
- what prevents the change, for example a deployment that does not belong to the new application, or a half-interface that does not fit the new applications

If a preview opens, nothing is saved until you confirm. Changes that need no preview are saved immediately. **Cancel** or Escape keeps the interface as it was.

#### Half-interfaces { #half-interfaces }

A half-interface is an extract or a load that several interfaces share through the same middleware: the same business application, the same middleware, the same direction. Its name, trigger type, pattern, format and job name are set once and apply to every interface that uses it. In each environment, its [shared configurations](#shared-configurations) hold the deployments and technical values.

A leg that uses a half-interface shows **Half-interface** and its name under its type. Its values are read-only on this tab. Click the name to open the half-interface: its side, its application, its middleware, the interfaces and instances that use it (**Used by**), and its history. To delete an unused half-interface or configuration, open the [Legs tab of the middleware](applications.md#legs). This requires administrator access to Applications.

With `applications:member`, the menu at the end of a leg offers:

- **Share this leg**, on an extract or a load whose application and middleware are known. Give the half-interface a name. With one middleware, Kadratis proposes "application → middleware · interface". The leg keeps its values. Confirm with **Share**
- **Reuse a half-interface** appears under a private leg when a half-interface with the same side, application and middleware exists. Pick one: the preview lists the values of the leg it replaces and the instances of this interface. Confirm with **Reuse**
- **Edit for all**, on a shared leg: its name and four values. The preview lists the interfaces and instances that change. Confirm with **Save for all**
- **Make independent**, on a shared leg: the leg keeps its current values as its own, and so do its bindings that used a shared configuration. Their network links are copied to them. The half-interface stays for the other interfaces

---

### Environments

The Environments tab shows where and how the interface runs, through its instances.

#### Instances { #instances }

An instance is the interface running in one environment. Most interfaces have one instance per environment: one in production, one in QA. An environment holds several instances when the same interface runs on separate deployments, for example a North site and a South site, or one production per company. Each instance has:

- its **Environment**. Its deployments can sit elsewhere: a QA instance may read a production source, and the tab says so
- a **Name**, optional. It is required when its environment already has an instance, to tell them apart (e.g., North site). An instance without a name, alone in its environment, is named by its environment
- a **Lifecycle**, the interface's by default
- its **Companies**: none means every company of the interface. Ticking some restricts the instance to them, among the companies of the interface
- at most one binding per leg

For the same environment and companies, Kadratis checks the entire path when you save, copy or import an instance. A new name or status alone cannot distinguish two identical transfers. For parallel transfers, specify what differs, such as the job name or an endpoint.

Each instance shows its name, its lifecycle, its restriction, the legs it covers (**2 of 3 legs**) and **Discontinuous path** when a leg ends on a deployment other than the one where the next leg starts.

**Views**: **Columns** shows one column per instance, grouped by environment, and one row per leg. **Rows** shows one row per binding, with filters by environment and by company. The tab opens on **Columns** up to eight instances, on **Rows** beyond. Opening an instance from the [Interface Map](interface-map.md) opens this tab on it, highlighted.

**Managing instances** (`applications:member`):

- **Add an instance**, or **+** on an environment group, opens a window: the environment, the name, the lifecycle, the companies, then a leg and its two deployments. An instance starts with one binding
- The menu of an instance offers **Edit** (name, lifecycle, companies), **Add a binding** for each leg it does not cover, **Add an instance for a company**, **Move to** another environment, and **Delete**
- **Add an instance for a company** builds a new instance of the same environment from this one, restricted to the company you choose. Each binding moves to the deployment of that company, as a [copy for one company](#copying-interfaces) does. The window lists what is taken and what is left out, with the reason. The new bindings are private, even when the original ones use a shared configuration
- **Move to** changes the environment of an instance. Its bindings keep their deployments. The preview lists the mapping rules that now apply or no longer apply, and the environment gaps created or lifted. Confirm with **Move**
- **Delete** removes the instance with its bindings and their links to network connections. The preview lists them, and the half-interfaces and shared configurations that stay

Removing the last binding of an instance removes the instance too: the preview says so.

#### Cells and bindings

A cell is one leg of one instance. A binding fills it with the two deployments that run the leg. A cell shows:

- the status of the binding, or **Missing binding**
- its two deployments, each with its application and [label](applications.md#deployments)
- **Half-interface** or **Shared configuration of** and a name, when it shares something
- its first network connection, with a count of the others (`+2`). An **Active** binding with no network connection shows an orange icon, **Missing connection** in its tooltip
- the environment gaps, in orange: **Joins two different environments**, **Uses an environment other than the instance's**, **Production used outside production**
- an orange warning icon when a deployment serves none of the companies of the interface. The tooltip names the side. Kadratis keeps such a binding as it is


**The binding window**: click **+** on an empty cell, or **Edit** in the menu of a cell. The subtitle gives the trigger type, pattern and format of the leg. The window holds:

- the two deployments, chosen by role. The deployments offered serve a company of the instance, those of the instance's environment first. **See the other environments** shows the others. A **Suggestion** follows the adjacent legs of the instance: **Use** takes it. When an end has no deployment to offer, the window says why
- the path of the instance, deployment after deployment, with its gaps
- **Integration tool**, when several middleware applications can run the leg
- **Status**: the [lifecycle statuses](it-ops-settings.md#lifecycle-statuses). A new binding starts **Proposed**
- **Authentication mode**, **Source endpoint**, **Target endpoint**, **Trigger details**, **Job name override** (it replaces the job name of the leg), **Monitoring URL** and **Notes**
- **Network connections**: the links to the connections of your [connection registry](connections.md), added and removed at once. They trace the path from the interface down to the network. Reading them needs access to Infrastructure

Click **Save** to update the binding. **Remove** shows a preview before deleting the binding and its links. The network connections stay in the registry. Readers can inspect the same details in a read-only window.

#### Shared configurations { #shared-configurations }

A shared configuration is the binding of a half-interface in one place: its two deployments and its technical values (status, authentication mode, endpoints, trigger details, job name, monitoring URL, notes, integration tool) and its network connections. The bindings of several interfaces use it. A change made once applies to all of them.

When you share a binding, the configuration keeps the output format and job name in use at that time. Changing the defaults on the half-interface leaves these values in place. The list offers compatible configurations used by another instance. You can find unused configurations on the [Legs tab of the middleware](applications.md#legs).

**Example**: SAP sends one customer extract to the integration platform, which delivers it to the CRM, the online shop and the data warehouse. These are three interfaces with the same extract leg. Share that leg once as the half-interface "SAP → Integration platform · Customer master". In production, one shared configuration holds the SAP production deployment, the platform production deployment, the extract job and the endpoint. The production bindings of the three interfaces use it. When the endpoint moves, **Edit for all** changes it for the three, and the preview names them.

On a leg that uses a half-interface:

- An empty or private cell offers **Use a shared configuration** in its window. Pick one among the compatible configurations, those of the instance's environment first, each with its status and the interfaces, instances and environments that use it. The preview compares the values of the binding with those of the configuration and lists what is lost, network links included. Confirm with **Use** or **Replace**. When no configuration fits, the window says **No compatible shared configuration.**
- A shared cell opens with **View**. Its window shows the binding and the network connections of its configuration. Adding or removing a connection there applies to every binding that uses the configuration, after a preview
- **Edit for all** in the menu of a shared cell changes the deployments and values of the configuration. The preview lists the interfaces and instances reached and their environment gaps
- **Make independent** gives the binding its own copy of the values and network links. The configuration stays for the others. To remove a shared binding, make it independent first

To share a private binding, save any changes and choose **Share this configuration**. The preview shows how many network links will move to the shared configuration. The deployments, values and status stay the same. Other instances can then use this configuration. You can also create a shared configuration through [a series](#creating-a-series), the [interface file](#the-interface-file) or [Kad](ai-assistant.md).

---

### Data mapping

The Data mapping tab is where you describe how source fields turn into target fields. It is organised around two concepts:

- **Mapping rules** describe a single mapping decision: one or more source fields, one or more target fields, an operation (direct copy, transform, lookup, split, merge, filter, default value, or a custom operation), and optional condition / business / middleware notes.
- **Mapping groups** are folders that organise the rules into themed sections (for example "Header", "Customer block", "Line items", "Footer"). Rules can be assigned to a group or left ungrouped. Two baseline groups, **Head** and **Item**, are always present; you can add more.

The tab works on the interface's **default mapping set**. The header bar shows the set name, the current revision number, the rule and group counts.

**Filtering rules**:

Use the **Group view** dropdown above the rules table to focus on:

- **All rules** (default)
- **Ungrouped** rules (with the count)
- A specific group (showing the order, title, and rule count)

**Managing groups**:

Click **Manage groups** to open the group manager. From there you can:

- Add a new group (title, optional description, order)
- Edit an existing group
- Delete a non-baseline group (rules assigned to it move to Ungrouped)

The **Head** and **Item** baseline groups can be selected but not edited or deleted.

**Adding or editing a rule**:

Click **Add rule** or click any rule row to open the rule drawer on the right. Rule fields:

- **Rule title** (required) and optional **Rule key** (a stable technical identifier for exports or downstream systems)
- **Group**: Assign to a group or leave Ungrouped
- **Source field(s)**: One row per source binding. Each row has a **path** (e.g., `origin.customerId`) and an optional **type** (string, number, date, etc., or any free-text descriptor). Use multiple rows to model 1:N or N:1 mappings.
- **Target field(s)**: Same structure, one row per destination binding
- **Operation**: Direct copy, Transform, Lookup, Split, Merge, Filter, Default value, or **Other** (with a free-text label)
- **Applies to leg**: Restrict the rule to a specific leg (e.g., only the EXTRACT leg) or leave as **All legs**
- **Environments**: Restrict the rule to some environments where the interface has bindings, or leave **All declared environments**
- **Order**: Display order within the group
- **Condition**: When the rule applies
- **Business rule**: Plain-language explanation of the business logic
- **Middleware / transformation note**: Implementation notes for the middleware or ETL team
- **Remarks**: Anything else worth noting

The mapping table summarises each rule by listing the source bindings, an arrow, and the target bindings, plus the operation, the group it belongs to, and the leg scope. Click a row to edit it, or use the row's icons to edit or delete.

**Tip**: Keep one rule per logical decision rather than one rule per field. A rule that takes three source fields and produces one concatenated target field is clearer than three near-identical rows, and the operation field makes the intent explicit.

---

### Relations

The Relations tab shows what this interface depends on and what depends on it, with its links and files. The knowledge documents linked to the interface come first, then the upstream interfaces, the downstream interfaces, and the links and files. The tab badge counts the upstream and downstream interfaces, and the links and files. Knowledge documents are not counted.

**Upstream interfaces** and **Downstream interfaces**: one table each, with the reference (`INT-4`), name, source application, target application and lifecycle. Click a row to open the interface. A retired interface stays listed with its row greyed out. Use these sections to document an order, such as "Order Sync must run before Invoice Sync".

A dependency goes one way. If you add interface B upstream of interface A, B appears upstream on A only. A does not appear downstream on B.

**Adding and removing interfaces** (`applications:member`): **Add** at the right of a section opens a search of interfaces. Type a name or a reference and pick a result: the link is saved at once. The search leaves out this interface and the interfaces already in the section. To remove a link, hover the row and click the cross at its end. Removing a link deletes neither interface. Readers see the tables read-only.

**Links and files**: the web links of the interface (specifications, documentation pages, monitoring dashboards) and its files, one row each with its name, the domain of the link or the size of the file, and the date it was added. Click a link to open it in a new tab, or a file to download it. With `applications:member`:

- **Add link** opens a dialog for a URL and an optional name; the link is saved at once. To change a link, hover its row and click the pencil.
- **Attach file** opens the file chooser. You can also drop files on the section.
- To remove a link or a file, hover the row and click the cross. Removing a link shows a message and offers **Undo**, which creates the link again. Deleting a file asks for confirmation first.

**Tip**: Attach the specification and the mapping documents to the interface, so the people who run it find them in one place.

---

## Copying interfaces

There are three ways to copy interfaces in Kadratis.

### Duplicate Interface (from the Interfaces grid)

Use this when you want an independent copy of an interface, typically to create a similar integration between the same or different applications.

1. Select an interface in the grid
2. Click **Duplicate interface**
3. Choose whether to copy environment bindings:
   - **Without bindings**: A clean copy: just the interface definition, legs, owners, and metadata
   - **With bindings** (**Copy environment bindings**): Also copies the instances and their bindings. Each binding keeps its source and target deployments and its integration tool, and starts **Proposed**. Endpoints, authentication, job names and the other details of its environment are left empty
4. Optionally, choose a company in **For one company** (see below). **No, keep its companies** is the default

The copy is independent. A shared leg becomes a private leg with the same definition. All copied bindings are private. The same fields are cleared whether the original binding was private or shared. Each instance keeps its name, environment and companies. Network links stay with the original.

**For one company**: use it when the same two applications exchange the same data for another company, on other deployments. The field offers the companies of the source and of the target, and shows when they have some. The copy is restricted to the company chosen. Each binding copied moves, side by side, to the deployment that serves the company in its environment: among those that serve it, the one with the fewest companies. A side whose application does not use the company keeps its deployment, and so do the middleware's.

With **Copy environment bindings** ticked and a company chosen, **Instances to copy** lists the instances of the interface, all ticked. Untick those you leave out. The dialog then shows the bindings before you confirm, instance by instance:

- the bindings copied onto the company's deployments, each with its leg and its two deployments
- the bindings not copied, with the reason: several deployments of a side serve the company equally, or no deployment of that side serves it
- **None of its bindings can be copied: this instance is not created.**
- **Not copied (left out of the selection)**: the instances you unticked

**What gets copied**:

| Data | Copied |
|------|--------|
| Interface definition (name, apps, route type) | Yes |
| Legs (extract / transform / load / direct) | Yes |
| Middleware applications | Yes |
| Owners (business and IT) | Yes |
| Companies of the restriction | Yes |
| Dependencies | Yes |
| Key identifiers | Yes |
| External URL links | Yes |
| Data residency | Yes |
| Specification | Yes, with its images |
| Instances and bindings | Optional |
| Mapping groups and rules | No |
| Attachments | No |

The copy gets its own reference. Its name ends in “ - copy” in English, with a translated suffix in the other languages. The interface code keeps the technical suffix `-copy`. An empty code stays empty.

### Creating a series { #creating-a-series }

Use **Create a series**, in the header of an interface, when one application sends the same data to several others, or receives it from several. The interface you start from is the model. The button needs `applications:member` and an interface with a source and a target.

1. **This interface**: choose **Feeds several targets** (the source stays, the targets change) or **Receives from several sources**
2. **Applications on the other side**: pick the applications. Each one makes a row
3. For each row, **Create or complete an interface**: a **New interface**, with its name and an optional business code, or an existing interface with the same route between the two applications. Then pick, for each instance of the model, the deployment of the row's application. The deployments of the instance's environment come first
4. On a route through middleware, **Share the common leg** uses one half-interface for the whole series. If the leg was private, only the bindings reused by the series become shared configurations. Their network links follow them. If the leg was already shared, its private bindings stay private
5. **Check** shows the preview, row by row: the interface created or completed, each new instance and its bindings with their real environments and gaps, what is left to complete, and what the shared leg reaches. Then confirm with **Create N interfaces** or **Complete the interfaces**

A new interface takes the model's route, middleware, data category, business purpose and process, data class, personal data fields, business objects, main use cases and functional rules. Only the leg on the unchanged side keeps its values. The series does not copy endpoints, transformations, mapping, network links or dependencies. Instances that reuse a shared configuration use its endpoints and network links directly. A series holds 50 rows, 10 instances per row and 100 instances in all.

### Version Migration (from Application versioning)

Use this when upgrading an application to a new version and you need to migrate interfaces to the new version. See [Applications > Version management](applications.md#version-management) for details.

**Key differences from Duplicate**:

| Aspect | Duplicate | Version Migration |
|--------|-----------|-------------------|
| Purpose | Create independent copy | Migrate to new app version |
| App references | Unchanged | Updated to new version |
| Middleware references | Unchanged | Updated if app is middleware |
| Dependencies | Copied | Not copied |
| Bindings | Optional (deployments unchanged, or those of the company chosen) | Optional (deployments mapped to new app) |
| Lifecycle | Preserved | Reset to Proposed |
| Name suffix | " - copy" | " (new version)" |

---

## Ask the assistant

Ask Kad which instances an interface has, in which environments, and which deployments their bindings use, leg by leg.

[Kad](ai-assistant.md) reads the companies of each interface, computed or restricted. It also restricts an interface to some companies, or clears the restriction, as a preview that you approve. When the change deletes bindings, the preview lists them, and approving it checks them again. Such a change cannot be undone: change the companies again with a new preview.

Kad can move an instance to another environment while keeping its deployments. It can share a saved binding on a half-interface, or prepare a series that creates or completes interfaces. Check the preview and approve the change. You can also ask Kad to change a route. Tell it which mapping rules to move to a new leg and which to remove. Check the affected instances, bindings and network links before approving.

---

## Tips

- **Document the "why" first**: Use the **Specification** on the Overview tab to capture intent before diving into legs and bindings.
- **Use the side panel from any tab**: Owners, criticality, PII flag and the rest persist immediately, so you can update them while reviewing rules or bindings.
- **One interface, many environments**: Don't create separate interfaces for each environment. Use one interface with one instance per environment, and more instances where sites or companies run it on their own deployments.
- **Share what is the same**: When a middleware receives the same extract for several interfaces, share that leg once as a half-interface and use one shared configuration per environment.
- **Group your mapping rules**: For interfaces with more than a handful of fields, organise rules into mapping groups (Header, Item lines, Footer, etc.). It makes review and impact analysis far easier.
- **Keep middleware explicit**: If data flows through middleware, set the route type to **Via middleware** on the Flow tab and pick the middleware applications. The Interface Map will then render the real data path.
- **Duplicate for similar interfaces**: When creating a new interface that's similar to an existing one, use **Duplicate interface** to copy all settings, then modify what's different. For one sender and many receivers, use **Create a series**.
- **Link bindings to network connections**: In the binding window, link each binding to its network connection so you can trace the full path from business interface down to network connection.
