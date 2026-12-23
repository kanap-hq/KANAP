# Interfaces

Interfaces document the logical data flows between your applications. Each interface represents a business integration (the "why" and "what" of data exchange), independent of how it is technically implemented. The workspace lets you describe the interface, draw its flows, document how they run in each environment through its instances, specify the messages and their field-level mapping, and link related interfaces, documents, and attachments.

## Getting started

Navigate to **IT Landscape > Interfaces** to see your integration registry. Click **Add interface** to create a new entry, or open an existing one to edit it.

**Add interface** opens the interface page on the **Flow** tab, where its required fields are:

- The title: a descriptive name for the integration
- **Source application** and **Target application**, on the **Flow** tab

You can fill them in any order. Nothing is saved until all three are filled. As soon as they are, Kadratis creates the interface with everything the draft holds and assigns its reference (`INT-4`). The page moves to the interface, and **Instances**, **Data mapping**, **Relations** and **History** open.

**Tip**: Set the **Route type** early. It controls which legs are generated automatically and what shows up on the Flow and Instances tabs.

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

Search for an application, a flow label, a job name, a mapping rule title or a mapped field. Each matching interface appears once. To see or change network links you need read access to Infrastructure. Kadratis checks your access again when you confirm a change.

**Default columns**:

- **Reference**: The reference Kadratis assigns (`INT-4`)
- **Name**: Interface name
- **Environments**: Coloured dots for the environments where the interface has an instance (e.g., PROD, QA, DEV)
- **Source App** and **Target App** list all source and destination applications.
- **Route type** shows both **Direct** and **Via middleware** when an interface uses both. Either filter finds the interface.
- **Middleware** lists the applications on the route in alphabetical order.
- **Pattern** and **Format** show the values used across all legs. Hover over the cell to see the full list.
- **Companies**: The companies its instances run for, every environment together. **Whole group** replaces a list that would name every company in use. An interface without an instance in use shows the companies it could serve (see [Companies of an interface](#companies-of-an-interface))
- **Lifecycle**: Current status
- **Criticality**: Business importance
- **Created**: When the record was created

**Additional columns** (via column chooser):

- **Business process**: Linked business process
- **Interface code**: Your own short code, when set
- **Interface type**: Your own classification of the interface
- **Data category**: Type of data being transferred
- **Contains PII**: Whether the interface handles personal data
- **Restricted to**: The companies the interface is restricted to, when it is
- **Company outside the applications**: **Yes** when the restriction names a company of neither application
- **Env coverage**: Number of environments where the interface has an instance
- **Legs**: Number of legs set up in its instances
- **Instances**: Number of its instances
- **Half-interfaces**: Number of [half-interfaces](#half-interfaces) its legs use

The **Environments** dots and the four counts follow the **Environment** and **Deployments** filters above the grid. Hover over a count heading for details or click it to sort.

**Filtering**:

- Quick search by name, reference, interface code or business purpose
- Column filters on the text columns
- In **Middleware**, select one or more applications. Each interface that uses any of them appears once. The application reference (`APP-7`) distinguishes identical names. Select **No middleware** to find interfaces with no middleware assigned. Combine this filter with **Route type** to narrow the results.
- Select one or more values in **Pattern** or **Format**. Any selected value matches. Combining REST and XML finds interfaces that use both, even on different legs. Each interface appears once.
- **Companies** and **Restricted to** filter by company. **None** finds the interfaces without a company
- **Company outside the applications** filters on **Yes** to find the restrictions to review
- **Lifecycle**, **Criticality**, **Business process**, **Interface type**, **Data category** and **Contains PII** use checkbox filters, so you can pick several values at once. The **Criticality**, **Interface type** and **Data category** filters also offer **(Blank)** for interfaces without a value

Two filters above the grid act on the [instances](#instances) of the interfaces. The cross clears them.

- **Environment**: the environment of the instance (**All** by default)
- **Deployments**: where the deployments of the instance are (**All** by default)
    - **Outside the instance's environment** finds, for example, a QA instance that reads a production source
    - **Across two environments** finds an instance with a leg that goes from one environment to another
    - **At least one in Prod**, and the same for each environment, finds the instances that use a deployment there

Both filters must apply to the same instance. For example, choose **QA** under **Environment** and **At least one in Prod** under **Deployments** to find tests that use production systems. An interface with a separate production instance only appears if its QA instance also uses production. The [Interface Map](interface-map.md) and the **Legs** tab of a middleware application have the same filters.

**Sorting**:

- **Criticality** sorts by severity, in the order of the levels in [Classifications and continuity](it-ops-settings.md#classifications-and-continuity). Interfaces without a value come last

**Actions**:

- **Add interface**: Create a new interface (requires `applications:member`)
- **Duplicate interface**: Create a copy of a selected interface (requires `applications:member`). Select exactly one row to enable this action. A dialog lets you choose whether to copy the instances, and whether to make the copy for one company (see [Copying interfaces](#copying-interfaces) below).
- **Delete**: Remove selected interfaces (requires `applications:admin`). Before the confirmation, the window lists the interfaces that have instances as kept. Check **Also delete the instances** to delete them with their instances; their connections stay. The message then names the interfaces deleted and those kept, with the reason.
- **Import** and **Export**: read and write the [interface file](#the-interface-file)

### By half-interface

Choose **By half-interface** above the grid to group the results by shared leg. Expand a group to see the interfaces that use it. **Without half-interface** groups the others. Choose **By interface** to return to the list. Both views use the same search, column filters, **Environment** and **Deployments**.

**See the N in the list** goes back to the list, filtered on that half-interface. The filter shows as a chip (**Half-interface:** and its name) with a button to clear it. An interface opened from a group keeps the group: the previous and next arrows of the interface page walk through it.

---

## The interface file { #the-interface-file }

The interface file is a CSV file or a single-sheet Excel workbook. Each row describes an interface, a leg, a half-interface, a shared configuration, an instance, a leg set up in an instance or a link to a network connection. The `row_type` column identifies the type. The column names stay in English in all languages. The file uses codes for values from your settings lists. For an interface, `interface_type` and `data_category` are optional.

Use **Export** with Reader access to Applications to download the results in CSV or Excel. The export respects the search, the column filters, **Environment**, **Deployments** and the half-interface filter. It includes the legs, the instances with their configurations, the half-interfaces and the shared configurations. Network links and the servers that run jobs require read access to Infrastructure. A message tells you if they were omitted.

Simple exchanges keep the original file format. If the same leg runs several times in one instance, for example, Kadratis adds rows for the connections between steps and marks the file with `file_version` 2. You can check this file in the same workspace. Keep all rows, columns and references together on one sheet. With the extended editor, you can change a usage status, private processing settings or the choice of an existing input. Review the report before loading. Kadratis calculates instance status from the usages.

To move an entire workspace with its field mappings, ask your administrator for a tenant transfer. Request the audit history as part of the transfer.

With Member access to Applications, click **Import** and choose a file or drop it in **Import the interface file**. Files with network links or servers that run jobs also require read access to Infrastructure.

1. Review the report. It lists records to create or update and explains any rejected rows. **To confirm** flags the rows that use a deployment outside the environment of their instance. It also shows how many other interfaces a change to a half-interface or shared configuration affects.
2. Click **Load** or, if the report lists changes to confirm, **Confirm and load**.

Import up to 100 interfaces per file. One rejected row prevents the entire import. Loading the same data twice creates no duplicates. Records omitted from the file stay in place. If the data changes after the check, review the updated report before loading again.

To create a template, export a few simple interfaces.

---

## The Interfaces workspace

Click any row to open the workspace. Edit the name in the header and the interface properties in the right panel. Three of its six tabs describe the exchange, from the idea to the detail:

- **Flow** draws the logical flows: the inputs, the outputs and what carries the data between them
- **Instances** documents how these flows run in each environment: deployments, jobs, addresses and network connections
- **Data mapping** specifies the messages that travel and the fields they hold

**Overview** holds the specification, **Relations** the links with other records, and **History** the [record changes](record-history.md).

**Values no longer offered**: The interface type, the data category, the lifecycle, the criticality, the data class, and the status and the authentication mode of an instance list the values still offered in [IT Landscape Settings](it-ops-settings.md). A value with **Stop offering** ticked stays on the interfaces and instances that already have it, which keep it when they are saved. The others cannot take it, on this page or through Kad. On the **Flow** tab, a trigger, a pattern or a format no longer offered stays available while a leg of the interface has it.

The header carries **View in map**, **Create a series** (see [Creating a series](#creating-a-series)) and **Delete**, a trash icon with its name in a tooltip (`applications:admin`). The confirmation uses the same check as **Delete**. It says this cannot be undone. When the interface has instances, it says so and offers **Also delete the instances**: the delete is available once that option is checked, the instances go with the interface, and the connections stay. The list opens again afterwards.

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

- **Interface type** (optional): Your own classification of the interface. Its values come from **Interface types** in the [IT landscape settings](it-ops-settings.md#interface-types)
- **Data category** (optional): The kind of data being transferred
- **Criticality**: Business importance
- **Data class**: Sensitivity level
- **Contains PII**: When switched on, a **PII description** field appears so you can detail what PII is included
- **Data residency**: Countries where the data flows

Field changes in the side panel are saved automatically, so you can update properties from any tab without switching context. The source and target applications, the route type and the middleware are set on the Flow tab.

### Companies of an interface { #companies-of-an-interface }

Kadratis combines the companies served by each delivery. For a single source and target, it uses the two applications (see [Applications](applications.md#properties-panel)):

- the companies that the source and the target have in common;
- with no company in common, the companies of both.

For example, SAP used by A, B and C sending to Salesforce used by A and B serves A and B. An application of A sending to an application of B serves A and B. The companies follow the changes of the two applications. The **Companies** field then has **Automatic** ticked, followed by these companies. It is ticked by default. When every company in use in the workspace is served, the screens say **Whole group** instead of listing them.

**Restricting an interface**: when the same two applications exchange different data for each company, create one interface per company and tick its companies in the **Companies** field. Ticking a company unticks **Automatic** and restricts the interface to the companies ticked. The field offers only the companies of the source and target applications. Tick **Automatic** again, or untick the last company, to go back to the computed companies. Changing a source or a target is refused when the restriction names a company that would then belong to none of the source and target applications.

When the data is the same and only the deployments differ by company, keep one interface and give it one [instance](#instances) per company instead.

A company of the restriction that no longer belongs to any source or target application carries a warning icon. Untick it to remove it. The **Company outside the applications** filter of the list finds these interfaces.

When a company is removed from an application, the interfaces restricted to it lose it, or are deleted when it was their only company. The application's page lists them before anything is saved. See [Removing a company](applications.md#removing-a-company).

**Companies and instances**: each leg of an instance links deployments that serve a company of that instance: the companies the instance is restricted to, or else the companies of the interface (see [Instances](#instances)). Changing the companies of the interface can leave a leg whose deployment serves none of them, or an instance restricted to a company the interface no longer has. Such a leg is removed from its instance, and an instance loses that company. A window lists them before anything is saved, with the legs left without an instance and the connections that lose their interface. It refuses a change that would leave the restriction of an instance empty. See [Removing a company](applications.md#removing-a-company).

---

### Overview

The Overview tab holds the **Specification**, a managed rich-text document where you describe the interface end to end: business context, scope, contract, examples. It is the primary narrative document for the interface.

**Tip**: Use this tab as your single source of truth for prose. Mapping rules and technical legs live in the dedicated tabs below; keep this document focused on intent, scope, and the human-readable summary.

---

### Flow { #flow }

When creating an interface, choose the source, target and route. For a route through middleware, select the applications that carry the data. The list offers applications marked as ETL or middleware.

After saving, follow a line from left to right. Hover over an output or focus it with the keyboard to highlight its inputs. A middleware can forward the data without transforming it.

Direct flows are grouped. Each application appears once on each side, with a **Direct** box between the sources and the destinations they feed. If SAP sends data to Training, Badge and Absences, the drawing shows one input and three outputs. Destinations share a box only when the same sources feed them. When flows with different labels share a card, the card shows their labels, and so does the **Flow** field.

The source, the box and the destination open the same window. When the box holds several flows, choose the one to display in **Flow**, at the top of the window.

In the window of an existing input, output, middleware or direct flow, each field saves by itself: a choice at once, a text when you leave the field. The window stays open until you click **Close**. If a change also removes instance settings or affects mapping rules, Kadratis asks for confirmation first. **Back** restores the fields.

To add a source, click **+** beside **Inputs**. To add a destination, click **+** beside **Outputs**. When you add one, or switch between **Direct** and **Via middleware**, click **Save** to apply your choices.

- With **Direct**, the **+** of the outputs asks for the target application and one or several source applications. The **+** of the inputs asks for the source application and one or several target applications. If the interface has only one source or one target, Kadratis proposes it. Each pair of applications gets its own flow. In a direct flow, a mapping rule reads the fields of one source. To combine fields from several sources in one rule, use a middleware.
- With **Via middleware**, a new input goes from the source to the middleware and a new output from the middleware to the target. When the interface has a single output behind the middleware, a new input opens on **Via middleware** and feeds that output, even if other inputs already feed it. With several outputs, the window lists them: tick the ones the new input feeds.

Choose the middleware application in **Flow**. If the interface already uses just one, Kadratis preselects it. In **Instances**, choose a deployment of that application. On an existing flow, **By instance** means that each instance can use a different middleware application.

Open an input to choose its outputs, or an output to choose its inputs. To remove a link required by an active mapping rule, first edit the rule in **Data mapping**.

You can switch to **Direct** from an existing input if it alone feeds an independent output. If several outputs qualify, choose one. The input remains available through the middleware.

To remove an input, an output or a direct flow, open it and click **Remove**. Before you confirm, the window lists the configurations, network links and empty instances deleted with it, the messages left without a destination and the mapping rules that read the removed input. The messages and their rules stay in **Data mapping**. In the rules listed, choose the input again: the field shows **To clarify** until then. When a box holds several direct flows, only the one chosen in **Flow** is removed. The last input and the last output have no **Remove** button: delete the interface instead.

Open the middleware or the direct flow to see the messages sent to this destination. Choose **Create a message**, give it a name and click **Create and link**. **Link a message** adds an existing message. **Unlink** keeps the message and all its rules in **Data mapping**. Choose **View mapping** beside a message to open it. In the diagram, a message icon in the middle box shows that messages are linked. Hover over it to list them, or click it to open the first one in **Data mapping**.

#### Changing the route { #changing-the-route }

To change one delivery, open its destination. Choose **Direct** or a middleware and check the inputs that feed this destination. For example, changing the route to Training leaves the Badge and Absences deliveries in place. Review any affected rules and deployments before confirming.

When you change the route type, source, target or middleware, you may see a preview. Kadratis requires confirmation whenever the change removes an instance or the configuration of a leg, or affects a mapping rule tied to a leg that disappears. The preview shows the following details.

- the instances and configurations removed, or **Nothing is removed. The instances and their configurations stay.**
- the network connections left without any interface link
- the legs replaced by those of the new route, with their trigger type, pattern, format and job name
- the mapping rules limited to a leg that disappears. Choose a leg of the new route for each one, or **Remove the rule**. **For every rule without a choice** and **Apply** set the same choice for all the others
- what prevents the change, for example a deployment that does not belong to the new application, or a half-interface that does not fit the new applications

If a preview opens, nothing is saved until you confirm. Changes that need no preview are saved immediately. If you go back without confirming, the interface stays as it was.

---

### Instances { #instances }

An instance is one way the interface runs: in one environment, with its own deployments, jobs and addresses. Each instance has its own diagram. Click its name to collapse or expand it. A link from the [Interface Map](interface-map.md) takes you to the relevant instance. The heading gives its environment. A QA instance can read a production deployment.

Open the source or the destination you want to configure. In a direct flow, the source, the box and the destination open the same window. Under **Addresses, format and network**, set the trigger, pattern and format of this leg in this instance. For example, receive CSV and send XML. Your browser remembers whether you left this section open.

The window of an existing leg saves each field by itself, as in [Flow](#flow), and closes with **Close**. A change with wider effects, for example on a shared configuration, asks for confirmation first.

**To complete** identifies a missing leg. Open it to choose the deployments. If this instance does not use it, choose **Exclude from this instance**. An **Out of scope** leg contributes no status or company coverage.

##### Sources and destinations { #sources-and-destinations }

One instance can use several deployments of the same application, for example the two production deployments of a factory system. Click **+** beside **Inputs** (**Add a source**) or **Outputs** (**Add a destination**), then choose the deployment, its status and, if you know it, its job. Kadratis links it to every flow its application already has in this instance. The **+** is there while a deployment is still free in the environment of the instance.

Through a middleware, a destination reads every deployment of each of its sources: **Supplied by** shows **All deployments**. Choose one or several deployments to read only those.

##### Jobs { #jobs }

Enter the **Job name** and, in **Runs on**, the application or the server that runs it. A job is optional.

- **Direct**: enter the job once for all the flows of the box. Each flow keeps its own deployments, status, messages, addresses and network connections. Flows with different job names are drawn separately, each with its own source and destinations. The same applies to one job name that runs in different places. Flows without a job name stay grouped with the others while only one job name is known.
- **Middleware**: one box shows the middleware and the destinations it feeds. Its window lists the jobs it runs. **Runs on** first offers the middleware, the sources that feed it and the destinations it feeds. **Add a job** adds another one after it: the jobs run one after the other, in the order shown. Describe the calculation in **Data mapping**.
- **Source or destination behind a middleware**: its window shows its own job and the jobs of the middleware that run on its deployment. **Add a job** adds a job of the middleware that runs there.

When a box serves several destinations, **Applies to** says whether the job serves them all or **This flow only**. The field is available once a job name is given. To separate one destination, open it, choose **This flow only** and enter another job name. The arrow at the end of a job opens its details. The cross removes it.

A small terminal icon marks the application or the middleware where jobs run. When a direct job runs outside the applications drawn, or when its place is not specified, the icon is in the middle box. Hover over it to see the job names, and the place if it is outside the diagram. Click it to open the window that lists them.

Two instances of one environment can use the same deployments for the same companies, as long as something sets them apart, usually the job name. If a change would make them duplicates, for example clearing a job name, Kadratis refuses it and names both instances. Give one of them a different job, or delete one.

##### Messages of an instance { #instance-messages }

The middleware and the direct flow use the messages defined in **Flow**. Adding or removing a message here gives this instance its own list for this destination. Removing the last one leaves the list empty. Select **Return to the flow's list** to follow changes in **Flow** again. The message icon in the middle box lists the messages of this instance. Editing the rules of a message affects every route that uses it.

#### Half-interfaces { #half-interfaces }

A half-interface is an extract or load shared by several interfaces with the same application, middleware and direction. It provides defaults for each instance. Its [shared configurations](#shared-configurations) hold deployments and technical values. Each instance can have its own trigger and pattern.

In **Flow**, open the input or output and click the shared name to see its application, middleware, usages and history. To delete an unused half-interface or configuration, open the [Legs tab of the middleware](applications.md#legs). This requires administrator access to Applications.

A half-interface is created by a [series](#creating-a-series) with **Share the common leg**, by the [interface file](#the-interface-file) or by Kad. To run one job for several interfaces, open the input or output in **Instances** and choose **Reuse processing**. The button appears when another instance already has processing between the same deployments and in the same format.

When a leg uses a half-interface, the window of the input or output offers two actions with `applications:member`.

- **Edit for all** changes the name and the four values of the half-interface. The preview lists the interfaces and instances that change. Confirm with **Save for all**
- **Make independent**: the leg keeps its current values as its own, in every instance that used a shared configuration. The network links are copied there. The half-interface stays for the other interfaces

#### Add or change an instance { #environments }

With `applications:member`, choose **Add an instance** and fill in the window.

1. **Environment**: the list offers the environments where the applications of the interface are deployed.
2. **Status**: it applies to the instance and all its legs. You can then change each one in its own window.
3. **Name** and the restriction to some companies are optional.
4. Choose the source and destination deployments, and that of the middleware if there is one. A unique compatible deployment in that environment is preselected. Choose deployments in other environments explicitly. For direct flows, choose one deployment per source application and one per destination. You can complete a missing leg later.
5. **Job name** and **Runs on**: search for the place where the job runs. The list starts with the deployments the job reads or feeds. The other deployed applications follow (a scheduler, for example), then the servers (for a scheduled task, for example). Choosing or seeing a server requires access to Infrastructure. Without it, the field says that the server is hidden and you cannot change it. A server cannot be deleted while a job runs on it. When the instance has several jobs, open **Jobs** to fill in each one.

For a joint start, use **Add a destination** beside the first destination and choose each additional deployment. For separate launches, create one instance per site.

The instance is active as soon as one of its legs is active. Its status is calculated again when you change or remove a leg. Companies served depend on the deployments. A restriction narrows the scope. A second instance in the same environment needs other deployments, other companies or another job. A different name or status is not enough.

At the right of an instance header, two icons edit the instance or delete it. **Edit** changes its environment, its name and its restriction. A new environment keeps the deployments: review the environment differences and the mapping rules that start or stop applying. Removing the last leg removes the instance too.

#### Deployments and network connections

Open a source or a destination to check its deployments, job, authentication, endpoints, trigger, monitoring and notes. An orange warning identifies a deployment outside the expected environment or company scope. An orange broken link marks an active leg without a network connection. Open the link icon to inspect the connections. This requires access to Infrastructure. Removing a link keeps the [connection](connections.md) in the registry.

To link a connection, click **Add** in the network connections of its window. The list first offers the connections that involve a server of the source or destination deployment. Clear **Servers of these deployments only** to see them all. When these servers have no connection to offer, the list shows all connections from the start.

#### Shared configurations { #shared-configurations }

When Kadratis offers an existing result, check the job, format, addresses and network connections. Choose that result to reuse the processing, or **Keep separate**. Going back preserves your draft. Each usage keeps its own status.

Changing a shared address affects every usage in the preview, including those outside the filter. Choose **Make independent** before editing to change only this usage. Its settings and links to the same connections are copied.

---

### Data mapping { #data-mapping }

A message represents one type of exchange, such as an order or a cancellation. Each message has its own groups and rules. Choose a message in the band above the rules or click **Create a message**. You can select a destination now or link the message in **Flow** later. You can link the same message to several destinations. The line under the band names the open message and its destinations. Use the pencil to rename it and the bin to delete it. A message that still holds rules stays: delete its rules first. Deleting a message removes it from every route it was linked to.

Read each rule from the source field through the operation to the target field. Expand or collapse each group separately. Use the arrows in its header to see more rules.

Search by title, group or field. For example, searching for `currency` can find the order currency in the header and the same source field used on each line. Clear the search to see all the rules again.

1. Select **+** beside the group or choose **Add rule**. Check any suggested prefixes and complete the field names. You can write a field with its structure, for example `order.currency`.
2. Enter a title, an operation and the source and target fields. Field types are optional. A rule can read several fields or set a default without a source.
3. Open **Business rule, condition and scope** to explain when the rule applies, select environments and record its status. An empty environment selection covers every declared environment. **Implementation and examples** holds technical notes and sample values.
4. Save the rule. Select its row to change it later. **Duplicate** starts a separate rule with the same fields and settings. Give it its own title and check its fields before saving.

Use **Manage groups** to create, rename or remove a group. **Header** and **Line** are permanent. Change the group in a rule to move it without changing its fields. Removing a custom group leaves its rules under **Ungrouped**.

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
3. Choose whether to copy the instances (**Copy the instances**):
   - **Without the instances**: A clean copy: just the interface definition, legs, owners, and metadata
   - **With the instances**: The copy also has the instances and everything set up in them. Check the description of the copy before confirming.
4. Optionally, choose a company in **For one company** (see below). **No, keep its companies** is the default

Mapping groups and rules keep their order. Field assignments, conditions and processing locations point to the corresponding steps in the copy. Choosing a company requires permission to read companies. If the interface changes before you confirm, review the updated copy options.

A copy with the instances keeps their deployments, processing settings, statuses, exclusions and network links. The copy is independent of the original.

**For one company**: use it when the same two applications exchange the same data for another company, on other deployments. The field offers the companies of the source and of the target, and shows when they have some. The copy is restricted to the company chosen. Each leg copied moves, side by side, to the deployment that serves the company in its environment: among those that serve it, the one with the fewest companies. It stays on a deployment shared by the whole group when no other serves the company more closely. A side whose application does not use the company keeps its deployment, and so do the middleware's.

With **Copy the instances** ticked and a company chosen, **Instances to copy** lists the instances of the interface, all ticked. Untick those you leave out. The dialog then shows the legs before you confirm, instance by instance:

- the legs copied onto the company's deployments, each with its two deployments
- the legs not copied, with the reason: several deployments of a side serve the company equally, or no deployment of that side serves it
- **None of its legs can be copied: this instance is not created.**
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
| Instances and their settings | Optional |
| Mapping groups and rules | Yes |
| Attachments | No |

The copy gets its own reference. Its name ends in “ - copy” in English, with a translated suffix in the other languages. The interface code keeps the technical suffix `-copy`. An empty code stays empty.

### Creating a series { #creating-a-series }

Use **Create a series**, in the header of an interface, when one application sends the same data to several others, or receives it from several. The interface you start from is the model. You need `applications:member`.

Choose one end of a flow. Each new application gets a separate copy of the interface. All other flows stay the same. For each copy, name the interface and choose the replacement deployments. Review the preview before creating the series.

If the dialog asks which applications the interface feeds or receives data from, follow these steps for a simple series.

1. **This interface**: choose **Feeds several targets** (the source stays, the targets change) or **Receives from several sources**
2. **Applications on the other side**: pick the applications. Each one makes a row
3. For each row, **Create or complete an interface**: a **New interface**, with its name and an optional business code, or an existing interface with the same route between the two applications. Then pick, for each instance of the model, the deployment of the row's application. The deployments of the instance's environment come first
4. On a route through middleware, **Share the common leg** uses one half-interface for the whole series. If the leg was private, only the instances the series reuses get a shared configuration. Their network links follow. If the leg was already shared, its private configurations stay private
5. **Check** shows the preview, row by row: the interface created or completed, each new instance and its legs with their real environments and gaps, what is left to complete, and what the shared leg reaches. Then confirm with **Create N interfaces** or **Complete the interfaces**

A new interface takes the model's route, middleware, interface type, data category, business purpose and process, data class, personal data fields, business objects, main use cases and functional rules. Only the leg on the unchanged side keeps its values. The series does not copy endpoints, transformations, mapping, network links or dependencies. Instances that reuse a shared configuration use its endpoints and network links directly. A series holds 50 rows, 10 instances per row and 100 instances in all.

### Version Migration (from Application versioning)

Use this when upgrading an application to a new version and you need to migrate interfaces to the new version. See [Applications > Version management](applications.md#version-management) for details.

**Key differences from Duplicate**:

| Aspect | Duplicate | Version Migration |
|--------|-----------|-------------------|
| Purpose | Create independent copy | Migrate to new app version |
| App references | Unchanged | Updated to new version |
| Middleware references | Unchanged | Updated if app is middleware |
| Dependencies | Copied | Not copied |
| Instances | Optional (deployments unchanged, or those of the company chosen) | Optional (deployments mapped to new app) |
| Lifecycle | Preserved | Reset to Proposed |
| Name suffix | " - copy" | " (new version)" |

---

## Ask the assistant

Ask Kad which instances an interface has, in which environments, and which deployments they use, leg by leg.

Kad also reads the jobs: their name, schedule, authentication mode and notes, and the application or server that runs them. It reads the content of the mapping rules too. Ask, for example: "Which interface runs the Nightly orders job?" or "Which rules of INT-12 have a condition?"

When Kad reads an interface or its history, it does not receive the source and target addresses or the monitoring URL. It tells you to read them on the **Instances** tab.

[Kad](ai-assistant.md) reads the type of each interface and can find interfaces by type. It also reads their companies, computed or restricted. It can restrict an interface to some companies, or clears the restriction, as a preview that you approve. When the change removes legs from instances, the preview lists them, and approving it checks them again. Such a change cannot be undone: change the companies again with a new preview.

Kad can move an instance to another environment while keeping its deployments. It can share the configuration of an instance on a half-interface, or prepare a series that creates or completes interfaces. Check the preview and approve the change. You can also ask Kad to change a route. Tell it which mapping rules to move to a new leg and which to remove. Check the affected instances, configurations and network links before approving.

Ask Kad to change a single usage status. If the same leg runs several times, ask Kad to list the usages for that instance and specify the number you want. Check the deployments and the proposed status before approving.

---

## Tips

- **Document the "why" first**: Use the **Specification** on the Overview tab to capture intent before diving into legs and instances.
- **Use the side panel from any tab**: Owners, criticality, PII flag and the rest persist immediately, so you can update them while reviewing rules or instances.
- **One interface, many environments**: Don't create separate interfaces for each environment. Use one interface with one instance per environment, and more instances where sites or companies run it on their own deployments.
- **Share what is the same**: When one job serves several interfaces, choose **Reuse processing** in **Instances**. When you create a series, **Share the common leg** gives all its interfaces the same half-interface.
- **Group your mapping rules**: For interfaces with more than a handful of fields, organise rules into mapping groups (Header, Item lines, Footer, etc.). It makes review and impact analysis far easier.
- **Keep middleware explicit**: If data flows through middleware, set the route type to **Via middleware** on the Flow tab and pick the middleware applications. The Interface Map will then render the real data path.
- **Duplicate for similar interfaces**: When creating a new interface that's similar to an existing one, use **Duplicate interface** to copy all settings, then modify what's different. For one sender and many receivers, use **Create a series**.
- **Link legs to network connections**: In **Instances**, link each source and destination to its network connection so you can trace the full path from business interface down to network connection.
