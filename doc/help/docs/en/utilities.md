# Utilities

A utility is a common tool installed on your servers, such as a browser, 7-Zip, Notepad++ or a backup agent. Nobody manages it as an application, and nothing depends on it. It can still have vulnerabilities, so it is worth knowing which servers have it, and in which version.

The Utilities list holds these tools apart from your applications and your technologies.

## Where to find it

- Path: **IT Landscape > Utilities**, in the **Applications** group, under **Applications**
- Route: `/it/utilities`
- Permissions:

| Action | Permission |
|---|---|
| See the list and the records, export | `infrastructure:reader` |
| Create, edit, change the type | `infrastructure:member` |
| Delete | `infrastructure:admin` |

[Changing the type](#change-type) of a record from or to an application needs more rights.

## The three types { #three-types }

Each piece of software in Kadratis has one of three types:

| Type | How to choose |
|---|---|
| **Application** | Your teams use it and you manage it: owners, budget, deployments. |
| **Technology** | Other applications depend on it: database, web server, language. |
| **Utility** | A common tool installed on your servers: to list and to watch, nothing more. |

The three types share the same base: versions, servers, ends of support and vulnerabilities. They differ in what you manage around it:

| | Application | Technology | Utility |
|---|---|---|---|
| **Versions, servers, ends of support, vulnerabilities** | Yes, through its [tracked software](applications.md#tracked-software) | Yes | Yes |
| **Owners, contracts, budget lines** | Yes | Yes | No |
| **Environments and deployments** | Yes | No | No |
| **Vulnerability alerts by default** | On | On, except operating systems and cloud services | Off |

You choose the type when you create the record. The [inventory import](inventory-import.md) proposes one for each product it finds. When the choice turns out wrong, [change the type](#change-type): the versions, the servers and the vulnerabilities stay.

## The list { #list }

Each row is one utility, with its reference (`UTI-12`).

| Column | What it shows |
|---|---|
| **Reference** | The reference of the utility |
| **Name** | The name. Click it to open the record |
| **Publisher** | The publisher, with a filter. When vulnerabilities are followed, click it to open the [Vulnerabilities](vulnerabilities.md) page on the products of this publisher |
| **Versions** | The version, or the number of versions when there are several, for example "3 versions". Hover it to see each version with its servers |
| **Servers** | The number of servers that have it |
| **Vulnerabilities** | The vulnerabilities to review that are in your alerts. **No identifier** means that no vulnerability can be looked up. Shown when vulnerabilities are followed |

The **Vulnerabilities** column stays empty while the utility is out of the alerts, which is the default. See [Vulnerabilities and alerts](#alerts).

The search covers the name, the publisher and the reference.

**Actions**:

- **New utility** (`infrastructure:member`): creates a utility. See [Creating a utility](#create).
- **Export** (`infrastructure:reader`): downloads the list as a CSV or Excel file, with your filters, up to 10,000 rows. The file also says whether each utility is in the alerts.
- **Change type** (`infrastructure:member`): changes the type of the ticked utilities. See [Changing the type](#change-type).
- **Delete** the selected rows (`infrastructure:admin`): the confirmation counts what goes with them, such as their links to servers. A deletion cannot be undone.

## Creating a utility { #create }

Most utilities come from the [inventory import](inventory-import.md), with their versions and their servers. To add one by hand, click **New utility** and type its name.

- **It is a published product**: **Known products** lists up to five of them under the name. Click one to create the utility with its publisher, its identifiers and, for a product of the catalog, its versions. A product you already have shows its reference, and a click opens it.
- **It is not in the list**: fill in the name, then the publisher if you know it.

A name is unique among your technologies and your utilities together. When the name is taken, Kadratis says so: open the existing record and change its type if needed.

## The utility record { #record }

The record is one page. Its header holds the name, the reference (click it to copy it), the **History** button, **Change type**, and the trash icon for administrators of the infrastructure. The arrows open the previous and next utilities of the list. The **Publisher** is in the properties panel.

The page then shows, from top to bottom:

- **Versions**: each version in service, with its ends of support and its alert switch. **Suggest versions** proposes published versions to tick.
- **Servers**: the servers that have the utility, with the version of each one.
- **Vulnerabilities**: the vulnerabilities found for these versions. Shown when vulnerabilities are followed.
- **Vulnerability identifiers**: the CPE product identifiers and the CVE.org names that Kadratis uses to look up the vulnerabilities. The group is folded, and its title says what it holds.
- **Notes**: free text.

These sections work as they do on a technology: see [Technologies](technologies.md). When no product is linked to the utility, the top of the page proposes products with a close name, or a search. See [Linking a technology to its product](technologies.md#known-product).

A utility has no owner, support contact, contract, budget line, project, link or document. If one of your utilities needs them, change it to a technology or an application.

The end of support of a utility shows on its record. The [End of support](end-of-support.md) report leaves utilities out.

## Vulnerabilities and alerts { #alerts }

Kadratis looks up the vulnerabilities of your utilities like those of your technologies. By default, utilities are out of the vulnerability alerts: their vulnerabilities add nothing to the counts, to the badges or to the dashboard. You can read them at any time:

- on the record of the utility
- on the [Vulnerabilities](vulnerabilities.md) page: tick **Utility** in the **Type** column. When no utility is in your alerts, the page says so and offers **Show all**.

To follow them more closely, you have two choices:

- **All utilities**: turn on **Include the utilities in vulnerability alerts** in the [IT landscape settings](it-ops-settings.md#vulnerabilities).
- **One utility, or one version**: use the switches of the **Versions** section on its record. Your choice stays when the general setting changes.

No email goes out for a utility, even in the alerts: the emails go to the IT owners, and a utility has none. To receive emails about a tool, change it to a technology and name its IT owner.

## Changing the type { #change-type }

**Change type** is in the header of an application, a technology and a utility, and above the three lists for the ticked records, up to 200 at once.

| Change | Permission |
|---|---|
| Between technology and utility | `infrastructure:member` |
| To an application | `infrastructure:member` and `applications:member` |
| From an application | `infrastructure:member` and `applications:admin` |

Choose the new type. Before you confirm, the window says what stays, what moves, what no longer shows and what is lost. When you change several records, those that cannot change keep their type, with the reason, and the others go through.

The versions, the servers, the vulnerabilities with your decisions, and the history stay. The record takes a new reference, and links to the old one open the new record. A [merge](#merge) keeps less: see below. The change is written in the history. The [inventory import](inventory-import.md) follows the record: the next one updates it under its new type.

### Between technology and utility

The number stays: `TEC-29` becomes `UTI-29`. Nothing is erased.

- **From technology to utility**: the family, the hosting type, the description, the criticality, the recovery fields, the support notes, the owners, the support contacts, the contracts, the budget lines, the projects, the links and the documents no longer show. They come back if the record becomes a technology again.
- **From utility to technology**: choose a family if the record never had one. The rest is filled in on the technology.

An application that declares the software keeps its link to it.

### To an application { #to-application }

Kadratis creates an application, and the record becomes its [tracked software](applications.md#tracked-software).

- The description, notes, lifecycle, owners, support contacts, contracts, budget lines, projects, links, documents and incidents move to the application.
- Kadratis creates one deployment for each environment of its servers.
- The criticality and the companies are left for you to fill in, and the owners when there were none.
- The family, the hosting type and the replacement of a technology no longer show.
- The technologies that named this one as their replacement no longer have one. **Undo** does not bring this link back.

When **an application already has this name** and tracks no software, Kadratis creates none: the record becomes the tracked software of that application. The window names it.

- The application keeps its own fields. The description, notes and recovery values of the record no longer show.
- The owners, contracts, incidents and other links of the record are added to those of the application.
- The servers it is not on yet join the deployment of their environment. Kadratis creates the deployments that are missing.
- **This change cannot be undone.**

#### Merging the same product { #merge }

When an application already tracks the same product, the record is merged into its tracked software. Click **Merge** in the [tracked software](applications.md#tracked-software) of the application, or use **Change type** on the record. Kadratis recognises the same product by its catalog entry, by a common identifier, or by its name.

- **Versions, servers and vulnerabilities** are put together. A server that had the same version twice keeps one line, with its exact number.
- **Decisions**: where the application already has one on a vulnerability, it stays. Elsewhere, the decision of the record is kept.
- **The application** keeps its own fields. The owners, support contacts, contracts, budget lines, projects, links, documents and incidents of the record move to it.
- **Servers it is not on yet** join the deployment of their environment. Kadratis creates the deployments that are missing.
- **What is lost**: the history of the record, and its decisions where the application had its own. When the application had already taken over another record, old links to this one no longer work: the **Reference** line of the window says so.
- **A merge cannot be undone.**

### From an application

The application is deleted, and its software becomes a technology or a utility. **This change cannot be undone.** The window says so first.

- **What moves**: the owners, support contacts, contracts, budget lines, projects, links, documents and incidents. On a utility, they are kept without being shown, and the incidents keep their link to it.
- **The name**: the new record takes the name of the tracked software, or that of the application without one.
- **The versions**: the tracked software keeps its versions. When no version of it is known, or when the application had no tracked software, the version typed on the application is recorded on the servers of its active deployments.
- **What is lost**: deployments and environments, suite membership, predecessor and successors, data residency, the companies and departments using it, links without an address, knowledge links, linked tasks and requests, business processes, containers, the technologies it depends on, and the fields specific to applications (criticality, category, users, access methods, personal data).
- **Managed documents** stay in their library, among the unfiled documents.
- **To a technology**: choose a family. The hosting type comes from the locations of the servers, otherwise **On-prem**. Without servers, it is that of the application, otherwise **SaaS**. You can change it afterwards.

Several applications can track the same software:

- **You change them together**: they become a single record, under the name of the tracked software. The window says so on the **One record** line.
- **You change only some of them**: the others stay applications. They keep their link to the software, and declare it from then on.

### When the change is refused { #refusals }

The window gives the reason. A record keeps its type in these cases:

- **Operating system**: it stays a technology.
- **Name or catalog product already taken** by a record of the new type.
- **Application of this name that tracks another software**, to an application: click **Remove** beside its tracked software first, or delete the record.
- **Technology or utility declared by applications**, to an application: remove these links first.
- **Notes too long to be joined**, in a merge: the window names them. Shorten one, then try again.
- **Application used by interfaces**: it is the source, the target or the middleware of an interface, or interface flows go through its deployments.
- **Suite** that holds applications.
- **Contract or budget line you cannot see**, linked to the record, when the change is to or from an application. Ask someone who can see it to make the change.
- **Value the new record cannot take**, or **files missing** from storage.

### Undoing

After the change, the notice offers **Undo** for a few seconds. It is not offered when an application was deleted, when the record joined an application, nor after a change to an application when you do not have the right to delete applications. Between technology and utility, you can also change the type back at any time.

## No longer recording utilities { #stop }

If you do not want to follow these tools, turn off the recording. You need the right to administer the IT settings (`settings:admin`). There are two ways:

- In the [inventory import](inventory-import.md#utilities), **Stop recording utilities** in the **Utilities** group. The button shows when vulnerabilities are followed.
- In the [IT landscape settings](it-ops-settings.md#vulnerabilities), the **Record the utilities read in the inventory** switch.

The next imports then leave new utilities aside. The utilities you already have stay, and the imports keep their versions up to date. To remove them, select them in the list and delete them.

To keep a single tool that was left aside, use **Take back** in the import. To record them all again, use **Record utilities again** in the import, or turn the switch back on.

## Ask the assistant

[Kad](ai-assistant.md) reads the utilities and, with your approval, creates, changes and deletes them, links them to their product, changes the type of a record, and merges one into the application that tracks the same product. Ask, for example: "Which servers have 7-Zip, and in which version?" or "Change TEC-29 to a utility." When an application and a technology have the same name, Kad asks which one you mean. Like on the screen, a merge cannot be undone, nor can turning an application into a technology or a utility.

## Tips

- **Ask what would break**: when an application would stop without it, it is a technology. When nobody would notice, it is a utility.
- **Start without the alerts**: the vulnerabilities of common tools are many. Turn on the alerts of the few utilities that your exposed servers carry.
