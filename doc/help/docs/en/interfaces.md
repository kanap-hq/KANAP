# Interfaces

Interfaces document the logical data flows between your applications. Each interface represents a business integration (the "why" and "what" of data exchange), independent of how it is technically implemented. The workspace lets you describe the interface, draw its flows, document how they run in each environment through its instances, specify the messages and their field-level mapping, and link related interfaces, documents, and attachments.

## Getting started

Navigate to **IT Landscape > Interfaces** to see your integration registry. Click **Add interface** to create a new entry, or open an existing one to edit it.

**Add interface** opens the interface page on the **Flow** tab, where its required fields are:

- The title: a descriptive name for the integration
- **Source application** and **Target application**, on the **Flow** tab

You can fill them in any order. Nothing is saved until all three are filled. As soon as they are, Kadratis creates the interface with everything the draft holds and assigns its reference (`INT-4`). The page moves to the interface, and **Instances**, **Data mapping**, **Relations** and **History** open.

**Tip**: Set the **Route type** early. It controls which flows are generated automatically and what shows up on the Flow and Instances tabs.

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
- **Pattern** and **Format** show the values its instances run with, across all flows. They stay empty until someone chooses a value. Hover over the cell to see the full list.
- **Companies**: The companies its instances run for, every environment together. **Whole group** replaces a list that would name every company in use. An interface without an instance in use shows the companies it could serve (see [Companies of an interface](#companies-of-an-interface))
- **Lifecycle**: Current status
- **Criticality**: Business importance
- **Created**: When the record was created

**Additional columns** (via column chooser):

- **Business process**: Linked business process. Without a read of the business processes, an interface that has one shows **Value you cannot view**, and the column has no filter or sort
- **Interface code**: Your own short code, when set
- **Interface type**: Your own classification of the interface
- **Data category**: Type of data being transferred
- **Contains PII**: Whether the interface handles personal data
- **Restricted to**: The companies the interface is restricted to, when it is
- **Company outside the applications**: **Yes** when the restriction names a company of neither application
- **Env coverage**: Number of environments where the interface has an instance
- **Flows**: Number of flows set up in its instances
- **Instances**: Number of its instances

The **Environments** dots and the three counts follow the **Environment** and **Deployments** filters above the grid. Hover over a count heading for details or click it to sort.

**Filtering**:

- Quick search by name, reference, interface code, business purpose, application, middleware, job or message
- Column filters on the text columns
- In **Middleware**, select one or more applications. Each interface that uses any of them appears once. The application reference (`APP-7`) distinguishes identical names. Select **No middleware** to find interfaces with no middleware assigned. Combine this filter with **Route type** to narrow the results.
- Select one or more values in **Pattern** or **Format**. Any selected value matches. Combining REST and XML finds interfaces that use both, even on different flows. Each interface appears once.
- **Companies** and **Restricted to** filter by company. **None** finds the interfaces without a company
- **Company outside the applications** filters on **Yes** to find the restrictions to review
- **Lifecycle**, **Criticality**, **Business process**, **Interface type**, **Data category** and **Contains PII** use checkbox filters, so you can pick several values at once. The **Criticality**, **Interface type** and **Data category** filters also offer **(Blank)** for interfaces without a value

Two filters above the grid act on the [instances](#instances) of the interfaces. The cross clears them.

- **Environment**: the environment of the instance (**All** by default)
- **Deployments**: where the deployments of the instance are (**All** by default)
    - **At least one outside the instance's environment** finds, for example, a QA instance that reads a production source
    - **Flow across two environments** finds an instance with a flow that goes from one environment to another
    - **At least one in Prod**, and the same for each environment, finds the instances that use a deployment there

Both filters must apply to the same instance. For example, choose **QA** under **Environment** and **At least one in Prod** under **Deployments** to find tests that use production systems. An interface with a separate production instance only appears if its QA instance also uses production. The [Interface Map](interface-map.md) has the same filters.

**Sorting**:

- **Criticality** sorts by severity, in the order of the levels in [Classifications and continuity](it-ops-settings.md#classifications-and-continuity). Interfaces without a value come last

**Actions**:

- **Add interface**: Create a new interface (requires `applications:member`)
- **Duplicate interface**: Create a copy of a selected interface (requires `applications:member`). Select exactly one row to enable this action. A dialog lets you choose whether to copy the instances, and whether to make the copy for one company (see [Copying interfaces](#copying-interfaces) below).
- **Delete**: Remove selected interfaces (requires `applications:admin`). Before the confirmation, the window lists the interfaces that have instances as kept. Check **Also delete the instances** to delete them with their instances; their connections stay. The message then names the interfaces deleted and those kept, with the reason.
- **Import** and **Export**: read and write the [interface file](#the-interface-file)

---

## The interface file { #the-interface-file }

The interface file is a CSV file or a single-sheet Excel workbook. Each row describes an interface, a flow (`leg`), an instance, a job, a flow set up in an instance or a link to a network connection. The `row_type` column identifies the type. The column names stay in English in all languages. The file uses codes for values from your settings lists. For an interface, `interface_type` and `data_category` are optional.

Each job has one row (`job`), however many flows use it. The row holds its name, its place (`runs_on`) and its settings. On the row of a flow set up in an instance (`usage`), the `jobs` column names its jobs in order: write the `ref` of their rows, separated by `|`. The file leaves out the links between jobs and messages, and an import keeps those that exist.

Use **Export** with Reader access to Applications to download the results in CSV or Excel. The export respects the search, the column filters, **Environment** and **Deployments**. It includes the flows and the instances with their jobs. Network links and the servers that run jobs require read access to Infrastructure. A message tells you if they were omitted.

Simple exchanges keep the original file format. If the same flow runs several times in one instance, for example, Kadratis adds rows for the connections between steps and marks the file with `file_version` 2. You can check this file in the same workspace. Keep all rows, columns and references together on one sheet. With the extended editor, you can change a usage status, the settings of a job, the jobs of a usage or the choice of an existing input. Review the report before loading. Kadratis calculates instance status from the usages.

To move an entire workspace with its field mappings, ask your administrator for a tenant transfer. Request the audit history as part of the transfer.

With Member access to Applications, click **Import** and choose a file or drop it in **Import the interface file**. Files with network links or servers that run jobs also require read access to Infrastructure.

1. Review the report. It lists records to create or update and explains any rejected rows. **To confirm** flags the rows that use a deployment outside the environment of their instance, the jobs whose settings or message links would be deleted, and the other interfaces that a changed job affects.
2. Click **Load** or, if the report lists changes to confirm, **Confirm and load**.

Import up to 100 interfaces per file. One rejected row prevents the entire import. Loading the same data twice creates no duplicates. Records omitted from the file stay in place. If the data changes after the check, review the updated report before loading again. A file exported before jobs had their own rows is refused: export the interfaces again.

The import dialog offers two files to start from. **Download template** gives the columns alone. **Download an example** gives an Excel workbook with a complete interface: two flows through middleware, one instance for each of two companies and a job they share. Its **Notes** sheet says what each column takes and on which types of row. The references, such as `APP-11`, are those of the Fromage & Co sample data: replace them with yours. You can also export a few of your own interfaces.

---

## The Interfaces workspace

Click any row to open the workspace. Edit the name in the header and the interface properties in the right panel. Three of its six tabs describe the exchange, from the idea to the detail:

- **Flow** draws the logical flows: the inputs, the outputs and what carries the data between them
- **Instances** documents how these flows run in each environment: deployments, jobs and network connections
- **Data mapping** specifies the messages that travel and the fields they hold

**Overview** holds the specification, **Relations** the links with other records, and **History** the [record changes](record-history.md).

**Values no longer offered**: The interface type, the data category, the lifecycle, the criticality, the data class, the status of an instance, and the trigger type, the pattern, the output format and the authentication mode of a job list the values still offered in [IT Landscape Settings](it-ops-settings.md). A value with **Stop offering** ticked stays on the interfaces, instances and jobs that already have it, which keep it when they are saved. The others cannot take it, on this page or through Kad.

The header carries **View in map** and **Delete**, a trash icon with its name in a tooltip (`applications:admin`). The confirmation uses the same check as **Delete**. It says this cannot be undone. When the interface has instances, it says so and offers **Also delete the instances**: the delete is available once that option is checked, the instances go with the interface, and the connections stay. The list opens again afterwards.

### Interface properties (side panel)

The side panel stays visible across every tab. Click its **Properties** tab to collapse or expand it. Drag its left edge to widen it; a double-click on that edge brings back its usual width, and your browser remembers the width you chose. It holds three groups of fields:

**Identification**:

- **Reference**: Assigned by Kadratis, read-only
- **Interface code**: Your own short code
- **Companies**: The companies the interface serves. See [Companies of an interface](#companies-of-an-interface)
- **Business process**: Link to a business process from master data. Choosing one needs a read of the business processes: without it, the field shows **Value you cannot view** when a process is set, and saving the interface keeps that process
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

For example, SAP used by A, B and C sending to Salesforce used by A and B serves A and B. An application of A sending to an application of B serves A and B. The companies follow the changes of the two applications. The **Companies** field then has **Automatic** ticked, followed by these companies. It is ticked by default. When every company in use in the workspace is served, the screens say **Whole group** instead of listing them. When its instances run for other companies than these, an information icon beside the field names them: the list and the map show those.

**Restricting an interface**: when the same two applications exchange different data for each company, create one interface per company and tick its companies in the **Companies** field. Ticking a company unticks **Automatic** and restricts the interface to the companies ticked. The field offers only the companies of the source and target applications. Tick **Automatic** again, or untick the last company, to go back to the computed companies. Changing a source or a target is refused when the restriction names a company that would then belong to none of the source and target applications.

When the data is the same and only the deployments differ by company, keep one interface and give it one [instance](#instances) per company instead.

A company of the restriction that no longer belongs to any source or target application carries a warning icon. Untick it to remove it. The **Company outside the applications** filter of the list finds these interfaces.

When a company is removed from an application, the interfaces restricted to it lose it, or are deleted when it was their only company. The application's page lists them before anything is saved. See [Removing a company](applications.md#removing-a-company).

**Companies and instances**: each flow of an instance links deployments that serve a company of that instance: the companies the instance is restricted to, or else the companies of the interface (see [Instances](#instances)). Changing the companies of the interface can leave a flow whose deployment serves none of them, or an instance restricted to a company the interface no longer has. Such a flow is removed from its instance, and an instance loses that company. A window lists them before anything is saved, with the flows left without an instance and the connections that lose their interface. It refuses a change that would leave the restriction of an instance empty. See [Removing a company](applications.md#removing-a-company).

---

### Overview

The Overview tab holds the **Specification**, a managed rich-text document where you describe the interface end to end: business context, scope, contract, examples. It is the primary narrative document for the interface.

**Tip**: Use this tab as your single source of truth for prose. Mapping rules and technical flows live in the dedicated tabs below; keep this document focused on intent, scope, and the human-readable summary.

---

### Flow { #flow }

When creating an interface, choose the source, target and route. For a route through middleware, select the applications that carry the data. The list offers applications marked as ETL or middleware.

After saving, follow a line from left to right. Hover over an output or focus it with the keyboard to highlight its inputs. A middleware can forward the data without transforming it.

Direct flows are grouped. Each application appears once on each side, with a **Direct** box between the sources and the destinations they feed. If SAP sends data to Training, Badge and Absences, the drawing shows one input and three outputs. Destinations share a box only when the same sources feed them. When flows with different labels share a card, the card shows their labels, and so does the **Flow** field.

The source, the box and the destination open the same window. When the box holds several flows, choose the one to display in **Flow**, at the top of the window.

In the window of an existing input, output, middleware or direct flow, each field saves by itself: a choice at once, a text when you leave the field. The window stays open until you click **Close**. If a change also removes instance settings or affects mapping rules, Kadratis asks for confirmation first. **Back** restores the fields.

To add a source, click **+** beside **Inputs**. To add a destination, click **+** beside **Outputs**. When you add one, or switch between **Direct** and **Via middleware**, click **Save** to apply your choices.

- With **Direct**, the **+** of the outputs asks for the target application and one or several source applications. The **+** of the inputs asks for the source application and one or several target applications. If the interface has only one source or one target, Kadratis proposes it. Each pair of applications gets its own flow. In a direct flow, a mapping rule reads the fields of one source. To combine fields from several sources in one rule, use a middleware.
- With **Via middleware**, a new input goes from the source to the middleware and a new output from the middleware to the target. When the interface already has an output behind the middleware, a new input opens on **Via middleware** and feeds every output. A new output takes every input of its middleware. Untick what does not apply.

Choose the middleware application in **Flow**. If the interface already uses just one, Kadratis preselects it. In **Instances**, choose a deployment of that application. On an existing flow, **By instance** means that each instance can use a different middleware application.

Open an input to choose its outputs, or an output to choose its inputs. To remove a link required by an active mapping rule, first edit the rule in **Data mapping**.

You can switch to **Direct** from an input, an output or the middleware box when a single input feeds the output. From an input that feeds several outputs, choose the one to change. The input leaves the flow, unless it feeds another output. Kadratis asks for a confirmation only when instances already have settings on this flow: you will set them up again.

To remove an input, an output or a direct flow, open it and click **Remove**. Before you confirm, the window lists the configurations, network links and empty instances deleted with it, the messages left without a destination and the mapping rules that read the removed input. The messages and their rules stay in **Data mapping**. In the rules listed, choose the input again: the field shows **To clarify** until then. When a box holds several direct flows, only the one chosen in **Flow** is removed. The last input and the last output have no **Remove** button: delete the interface instead.

Open the middleware or the direct flow to see the messages sent to this destination. Choose **Create a message**, give it a name and click **Create and link**. **Link a message** adds an existing message. **Unlink** keeps the message and all its rules in **Data mapping**. Choose **View mapping** beside a message to open it. In the diagram, a message icon in the middle box shows that messages are linked. Hover over it to list them, or click it to open the first one in **Data mapping**.

#### Changing the route { #changing-the-route }

To change one delivery, open its destination. Choose **Direct** or a middleware and check the inputs that feed this destination. For example, changing the route to Training leaves the Badge and Absences deliveries in place. Review any affected rules and deployments before confirming.

When you change the route type, source, target or middleware, you may see a preview. Kadratis requires confirmation whenever the change removes an instance or the configuration of a flow, or affects a mapping rule tied to a flow that disappears. The preview shows the following details.

- the instances and configurations removed, or **Nothing is removed. The instances and their configurations stay.**
- the network connections left without any interface link
- the flows replaced by those of the new route, with their trigger type, pattern, format and job name
- the mapping rules limited to a flow that disappears. Choose a flow of the new route for each one, or **Remove the rule**. **For every rule without a choice** and **Apply** set the same choice for all the others
- what prevents the change, for example a deployment that does not belong to the new application

If a preview opens, nothing is saved until you confirm. Changes that need no preview are saved immediately. If you go back without confirming, the interface stays as it was.

---

### Instances { #instances }

An instance is one way the interface runs: in one environment, with its deployments and jobs. Each instance has its own diagram. Click its name to collapse or expand it. A link from the [Interface Map](interface-map.md) takes you to the relevant instance. The heading gives its environment. A QA instance can read a production deployment.

Open the source or the destination you want to configure. In a direct flow, the source, the box and the destination open the same window. It holds the deployments, the status, the [jobs](#jobs) and the network connections of this flow in this instance.

The window of an existing flow saves each field by itself, as in [Flow](#flow), and closes with **Close**. A change with wider effects, for example a deployment of another environment, asks for confirmation first.

**To complete** identifies a missing flow. Open it to choose the deployments. If this instance does not use it, choose **Exclude from this instance**. An **Out of scope** flow contributes no status or company coverage.

##### Sources and destinations { #sources-and-destinations }

One instance can use several deployments of the same application, for example the two production deployments of a factory system. Click **+** beside **Inputs** (**Add a source**) or **Outputs** (**Add a destination**), then choose the deployment, its status and, if you know it, its job. Kadratis links it to every flow its application already has in this instance. The **+** is there while a deployment is still free in the environment of the instance.

Through a middleware, a destination reads every deployment of each of its sources: **Supplied by** shows **All deployments**. Choose one or several deployments to read only those.

##### Jobs { #jobs }

A job is a name and the place where it runs: a deployment or a server. It carries its own technical settings, and several flows and interfaces can share it. A job is optional.

Enter the **Job name** and, in **Runs on**, the application or the server that runs it. While you type the name, Kadratis suggests the existing jobs, each with its place and the interfaces that use it. The jobs linked to the deployments of the box come first, under their own heading. Type a name, a place or an interface reference (`INT-33`) to find one. Choose one to link it with its settings. If you type the name and the place of an existing job, Kadratis links that job. A name without a place creates a new job, unless you choose one in the list.

**Add a job** adds another one, in every window. The jobs run one after the other, in the order shown.

- **Source or destination**: a job added here belongs to this flow. A new job gets the role **Extract** on a source and **Load** on a destination. Behind a middleware, the window also shows the jobs of the middleware that run on this deployment.
- **Direct**: enter the jobs once for all the flows of the box. Each flow keeps its own deployments, status, messages and network connections. Flows that have no job in common are drawn separately, each with its own source and destinations. Flows without a job stay grouped with the others until the box splits.
- **Middleware**: one box shows the middleware and the destinations it feeds. Its window lists the jobs it runs, and the jobs of its sources and destinations that run elsewhere than on their own deployment. **Runs on** first offers the middleware, the sources that feed it and the destinations it feeds. Describe the calculation in **Data mapping**.

When a box serves several destinations, **Applies to** says whether the jobs serve them all or **This flow only**. The field is available once a job is given. A flow without a job shows an empty name, even when the others in its box have one. To separate one destination, open it, choose **This flow only** and enter another job: the other flows keep theirs.

You can change the name or the place of a job in these windows. If another interface uses the job, the open interface gets its own job, with the same settings and message links, and the other interfaces keep theirs. Otherwise the job itself changes. To rename a job for all its interfaces, use [its window](#job-window).

The cross removes a job from the flow. Removing or replacing a job asks for confirmation when settings or message links would be lost. A job that no flow uses any more is deleted.

A small terminal icon marks the application or the middleware where jobs run. When a direct job runs outside the applications drawn, or when its place is not specified, the icon is in the middle box. Hover over it to see the job names, and the place if it is outside the diagram. Click it to open the window that lists them.

Two instances of one environment can use the same deployments for the same companies, as long as something sets them apart, usually the job. If a change would make them duplicates, for example removing a job, Kadratis refuses it and names both instances. Give one of them a different job, or delete one.

##### The window of a job { #job-window }

The arrow at the end of a job opens its window. Under the title, **Used by** names the interfaces that use the job. Each field saves by itself and applies to all of them.

- **Job name** and **Runs on**: a name and a place that another job already has are refused
- **Role**: **Extract**, **Transform**, **Load**, one or several
- **Trigger type**, **Trigger details**, **Pattern** and **Output format**. The first job of a flow starts with the trigger type, the pattern and the format of that flow, when it has any
- **Authentication mode** and **Monitoring URL**
- **Source addresses** and **Target addresses**: one address per line
- **Notes**

**Messages in INT-4** lists the messages of the open interface that this job handles. Use **Link a message** to add one, **Unlink** to remove it and **View mapping** to open its rules. You choose every link yourself.

##### Messages of an instance { #instance-messages }

The middleware and the direct flow use the messages defined in **Flow**. Adding or removing a message here gives this instance its own list for this destination. Removing the last one leaves the list empty. Select **Return to the flow's list** to follow changes in **Flow** again. The message icon in the middle box lists the messages of this instance. Editing the rules of a message affects every flow that uses it.

#### Add or change an instance { #environments }

With `applications:member`, choose **Add an instance** and fill in the window.

1. **Environment**: the list offers the environments where the applications of the interface are deployed.
2. **Status**: it applies to the instance and all its flows. You can then change each one in its own window.
3. **Name** and the restriction to some companies are optional.
4. Choose the source and destination deployments, and that of the middleware if there is one. A unique compatible deployment in that environment is preselected. Choose deployments in other environments explicitly. When an application has no deployment in this environment, **+ Create the … deployment** adds it from the list. For direct flows, choose one deployment per source application and one per destination. You can complete a missing flow later.
5. **Job name** and **Runs on**: choose an existing job, or type a new name and search for the place where the job runs (see [Jobs](#jobs)). The list of places starts with the deployments the job reads or feeds. The other deployed applications follow (a scheduler, for example), then the servers (for a scheduled task, for example). Choosing or seeing a server requires access to Infrastructure. Without it, the field says that the server is hidden and you cannot change it. A server cannot be deleted while a job runs on it. When the instance has several jobs, open **Jobs** to fill in each one.

For a joint start, use **Add a destination** beside the first destination and choose each additional deployment. For separate launches, create one instance per site.

The instance is active as soon as one of its flows is active. Its status is calculated again when you change or remove a flow. Companies served depend on the deployments. A restriction narrows the scope. A second instance in the same environment needs other deployments, other companies or another job. A different name or status is not enough.

At the right of an instance header, two icons edit the instance or delete it. **Edit** changes its environment, its name and its restriction. A new environment keeps the deployments: review the environment differences and the mapping rules that start or stop applying. Removing the last flow removes the instance too.

#### Deployments and network connections

Open a source or a destination to check its deployments, status, jobs and network connections. An orange warning identifies a deployment outside the expected environment or company scope. An orange broken link marks an active flow without a network connection. Open the link icon to inspect the connections. This requires access to Infrastructure. Removing a link keeps the [connection](connections.md) in the registry.

To link a connection, click **Add** in the network connections of its window. The list first offers the connections that involve a server of the source or destination deployment. Clear **Servers of these deployments only** to see them all. When these servers have no connection to offer, the list shows all connections from the start.

---

### Data mapping { #data-mapping }

A message represents one type of exchange, such as an order or a cancellation. Each message has its own groups and rules. Choose a message in the band above the rules or click **Create a message**. You can select a destination now or link the message in **Flow** later. You can link the same message to several destinations. The line under the band names the open message and its destinations. Use the pencil to rename it and the bin to delete it. Deleting a message removes its rules and takes it off every flow it was linked to. When it holds rules, the window first shows what each output loses: the number of rules, the instances affected and the inputs it no longer receives. When some rules do not name their output, only the total number of rules is shown. With or without rules, it names the groups you added, which are deleted with the message, and the jobs that are no longer linked to it. The jobs themselves and the deployments stay. The button reads **Delete anyway** when the message has rules, added groups, or links to flows or jobs, and **Delete** otherwise.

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
   - **Without the instances**: A clean copy: just the interface definition, flows, owners, and metadata
   - **With the instances**: The copy also has the instances and everything set up in them. Check the description of the copy before confirming.
4. In **Companies of the copy**, keep **The same as the original**, or reserve the copy for one company (see below)

Mapping groups and rules keep their order. Field assignments, conditions and processing locations point to the corresponding steps in the copy. Choosing a company requires permission to read companies. If the interface changes before you confirm, review the updated copy options.

A copy with the instances keeps their deployments, statuses, exclusions and network links. It uses the same jobs as the original: a change to a shared job applies to both. When the copy replaces the deployment where a job runs, it uses the job of the same name on the new deployment, or creates it with the same settings. The message links of the jobs go to the messages of the copy.

**A copy for one company**: use it when the same two applications exchange the same data for another company, on other deployments. The field offers the companies of the source and of the target, and shows when they have some. The copy is restricted to the company chosen. Each flow copied moves, side by side, to the deployment that serves the company in its environment: among those that serve it, the one with the fewest companies. It stays on a deployment shared by the whole group when no other serves the company more closely. A side whose application does not use the company keeps its deployment, and so do the middleware's.

With **Copy the instances** ticked and a company chosen, **Instances to copy** lists the instances of the interface, all ticked. Untick those you leave out. The dialog then shows the flows before you confirm, instance by instance:

- the flows copied onto the company's deployments, each with its two deployments
- the flows not copied, with the reason: several deployments of a side serve the company equally, or no deployment of that side serves it
- **None of its flows can be copied: this instance is not created.**
- **Not copied (left out of the selection)**: the instances you unticked

**What gets copied**:

| Data | Copied |
|------|--------|
| Interface definition (name, apps, route type) | Yes |
| Flows (extract / transform / load / direct) | Yes |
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
| Name suffix | " - copy" | " (new version)", in your language |

---

## Ask the assistant

Ask Kad which instances an interface has, in which environments, and which deployments they use, flow by flow.

Kad also reads the jobs: their name, the application or server that runs them, their settings, the messages linked to them and the other interfaces that use them. It reads the content of the mapping rules too. Ask, for example: "Which interface runs the Nightly orders job?" or "Which rules of INT-12 have a condition?"

When Kad reads an interface or its history, it does not receive the source and target addresses or the monitoring URL. It tells you to read them in the window of the job, on the **Instances** tab.

Kad prepares changes to the jobs as previews that you approve: add a job, new or already used by an interface, change it, remove it, and link or unlink a message. A change applies to every interface that uses the job, and the preview names them. You can also ask for another name or place for one interface only. Kad cannot undo these changes: ask for a new one.

[Kad](ai-assistant.md) reads the type of each interface and can find interfaces by type. It also reads their companies, computed or restricted. It can restrict an interface to some companies, or clears the restriction, as a preview that you approve. When the change removes flows from instances, the preview lists them, and approving it checks them again. Such a change cannot be undone: change the companies again with a new preview.

Kad can move an instance to another environment while keeping its deployments. Check the preview and approve the change. You can also ask Kad to change a route. Tell it which mapping rules to move to a new flow and which to remove. Check the affected instances, configurations and network links before approving.

Ask Kad to change a single usage status. If the same flow runs several times, ask Kad to list the usages for that instance and specify the number you want. Check the deployments and the proposed status before approving.

---

## Tips

- **Document the "why" first**: Use the **Specification** on the Overview tab to capture intent before diving into flows and instances.
- **Use the side panel from any tab**: Owners, criticality, PII flag and the rest persist immediately, so you can update them while reviewing rules or instances.
- **One interface, many environments**: Don't create separate interfaces for each environment. Use one interface with one instance per environment, and more instances where sites or companies run it on their own deployments.
- **Group your mapping rules**: For interfaces with more than a handful of fields, organise rules into mapping groups (Header, Item lines, Footer, etc.). It makes review and impact analysis far easier.
- **Keep middleware explicit**: If data flows through middleware, set the route type to **Via middleware** on the Flow tab and pick the middleware applications. The Interface Map will then render the real data path.
- **Duplicate for similar interfaces**: When creating a new interface that's similar to an existing one, use **Duplicate interface** to copy all settings, then modify what's different. For one sender and many receivers, keep one interface and add each destination in **Flow**, with **+** beside **Outputs**.
- **Link flows to network connections**: In **Instances**, link each source and destination to its network connection so you can trace the full path from business interface down to network connection.
