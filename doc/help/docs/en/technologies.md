# Technologies

Technologies record what the IT department runs or subscribes to so that applications can work: SQL Server, vSphere, Active Directory, Entra ID, Tomcat. Each technology lists its versions and their end of support dates, so you know which ones need attention before they become a risk.

## What counts as a technology

Kadratis describes your landscape in four boxes:

| Box | What it holds | Examples |
|---|---|---|
| **Applications** | What business users work in | ERP, CRM, payroll, intranet |
| **Technologies** | What the IT runs or subscribes to for those applications | SQL Server, vSphere, Active Directory, Entra ID, Tomcat |
| **[Utilities](utilities.md)** | Common tools installed on the servers | Browsers, 7-Zip, backup agents |
| **Assets** | Where it runs | Servers, virtual machines, clusters, cloud databases |

A server carries technologies. An application is hosted on servers and depends on technologies.

Record an application for what you manage as a service, with its owners, criticality, contracts and costs. Record a technology for a product installed on your servers, followed through its versions, end of support dates and vulnerabilities. People rarely work in a technology itself, yet other applications fail or become exposed when it fails. One product can be both: see VMware vSphere below. A tool that nothing depends on is a utility: see [The three types](utilities.md#three-types).

A few examples:

- **Entra ID**: a **SaaS** technology of the **Directory and identity** family, published by Microsoft. It runs on none of your servers. The applications that sign users in through it declare it.
- **Active Directory**: an **On-prem** technology of the same family, carried by your domain controllers. The applications that use it declare it.
- **VMware vSphere**: an **On-prem** technology installed on the vCenter server, while the hosts carry ESXi and the virtualization service is tracked as an application.
- **SQL Server**: one technology with one line per version in use (2016, 2019, 2022). Each server carries its own version, so the end of support report can name the servers still on an old one.
- **Windows Server**: a technology of the **Operating system** family. Each server records its version, and that technology is the server's operating system. See [Operating systems](#operating-systems).
- **A SaaS application**: no technology to record. The publisher maintains what it runs on.

One technology covers a product as a whole. "SQL Server" stands for every SQL Server you run; the versions carry the detail.

## Getting started

Navigate to **IT Landscape > Technologies** and click **New technology**.

The window opens on the **Catalog**: a list of common products with a short description, their publisher, family and hosting type. Search it by name or publisher, then click an entry. Kadratis creates the technology at once with its publisher, family, hosting type, CPE product identifiers, CVE.org names, its versions with their end of support dates, and the short description in your language, then opens it. An entry stays offered when a technology of the same name was typed by hand. Adding it completes that technology, and the entry says so (Completes TEC-10). For one typed under another name, see [Linking a technology to its product](#known-product). A search that matches a catalog entry you already adopted lists it under **Already in Kadratis**, with the reference of your record, and a click opens it; while the search is empty, that section stays hidden.

The catalog also knows the common tools of the servers: Chrome, Edge, Firefox, Microsoft Office, Acrobat, WinRAR, 7-Zip and Notepad++. They appear once you search for them, marked **Utility**, and adding one creates a [utility](utilities.md), whose alerts are off by default.

A technology adopted from the catalog stays up to date: when the publisher releases a new version or changes a date, Kadratis adds the version and moves the date (see [Versions from the catalog](#versions-from-the-catalog)).

When Kadratis receives the CVE.org list, the search also shows **Other products published on CVE.org**: the products the catalog does not have, each with its publisher and its number of vulnerabilities. Click one to create the technology with its name, its publisher and its CVE.org name. Its vulnerabilities are followed at once, and it has no version or support date until you add them. A product that one of your technologies already follows shows its reference, and a click opens it. See [Vulnerability identifiers](#vulnerability-identifiers).

For any other product, click **Enter a technology missing from the catalog**. Fill in:

- **Name** (required): unique among your technologies and your utilities.
- **Family**: what kind of technology it is (database, hypervisor, directory and identity, and so on).
- **Publisher**: suggestions come from your other technologies and from the catalog, so the same publisher keeps one spelling.
- **Hosting type**: where the technology runs. **On-prem** by default. See [Hosting type](#hosting-type).

**Permissions**:

- View: `infrastructure:reader`
- Create and edit: `infrastructure:member`
- Delete: `infrastructure:admin`

## Operating systems

The operating system of a server is a technology of the **Operating system** family. Add it to the server like any other technology, with its version: when the server has none yet, it becomes the server's operating system. The server page shows it first in its **Technologies** section, marked "Operating system". See [Assets](assets.md#operating-system).

The catalog offers Windows Server, Ubuntu, Red Hat Enterprise Linux, Debian, SUSE Linux Enterprise Server, Rocky Linux, AlmaLinux, Oracle Linux, Amazon Linux, Alpine Linux, CentOS, CentOS Stream, openSUSE Leap, SUSE Linux Micro, VMware Photon OS, FreeBSD, OpenBSD, IBM AIX, IBM i and Oracle Solaris. It lists the versions whose support ended in 2010 or later, and for Windows Server the long-term releases only.

What the two support dates mean depends on the publisher:

| Operating system | End of standard support | End of extended support |
|---|---|---|
| **Ubuntu**, **Red Hat Enterprise Linux**, **SUSE Linux Enterprise Server** | End of security updates | End of the paid extension |
| **Windows Server** | End of mainstream support | End of extended support |
| **Debian** | End of regular support | End of Debian LTS |

Any technology can be an operating system: put VMware ESXi or FortiOS in the **Operating system** family and it can be the operating system of a host or a firewall.

The catalog's operating systems come with CPE product identifiers, and Kadratis matches them with published vulnerabilities.

Linux distributions publish their vulnerabilities per package. Kadratis tracks the support of each version and matches the vulnerabilities that the publisher assigns to the version. It does not know which packages a server has installed, or at which level. For the Linux distributions of the catalog, the versions table links to the distributor's security tracker, where you can check each package. See [Versions from the catalog](#versions-from-the-catalog).

Operating systems are excluded from vulnerability alerts by default. Without the exact version of a server, an operating system would raise a very large number of vulnerabilities, most of them already patched. This applies to a technology of the **Operating system** family and to an operating system adopted from the catalog, whatever its family. An existing technology that you complete from the catalog as an operating system becomes excluded too. The servers whose [exact version](#exact-version) is known can count all the same: see [Servers whose exact version is known](vulnerabilities.md#known-servers). You can include it again: see [Vulnerability alerts](#vulnerability-alerts).

Installations upgraded from an earlier version keep their data: the operating systems the servers used, and the entries added to the former operating systems list of the settings, became technologies with their versions and dates.

---

## Working with the list

Each row is one technology. Click a row to open it.

**Default columns**:

| Column | What it shows |
|---|---|
| **Reference** | The technology's reference (`TEC-4`) |
| **Name** | The technology's name |
| **Family** | Kind of technology |
| **Publisher** | Who publishes it |
| **Servers** | Assets in service it is installed on. Clusters are not counted, nor the virtual machines of a host that carries it. The **Servers** badge of the record and the [End of support](end-of-support.md) report give the same number |
| **Applications** | Applications that declare it or are hosted on a server that carries it |
| **Next end of support** | The nearest end of support to come among the versions in use: the standard one, or the extended one when the standard ends have passed. Hover the date to see which. Shown in orange when it falls within the next 12 months. When a version in use has no support left, the date its support ended shows instead, in red: hover it to see the version and the next end to come |
| **Vulnerabilities to review** | The known vulnerabilities still to review on the versions in use that are in the alerts. Shown in orange with the count of critical or high ones (`3 · 1 critical or high`). Click it to open the [Vulnerabilities](vulnerabilities.md) page on this technology. **No identifier** shows instead when the technology has neither a CPE identifier nor a CVE.org name: Kadratis looks nothing up for it. Present when vulnerabilities are followed |

**Additional columns** (through the column chooser): **Lifecycle**, **Versions in use**, **IT owner**.

When vulnerabilities are followed, the **Publisher** column also opens the Vulnerabilities page on that publisher's products. See [Vulnerabilities](vulnerabilities.md) for when they are followed.

**Filtering**: **Family**, **Publisher** and **Lifecycle** offer checkbox filters. When vulnerabilities are followed, the filter of their column keeps the technologies with **No identifier** or **With an identifier**. The search box matches the name, the publisher and the reference.

**Actions**:

- **New technology** (`infrastructure:member`).
- **Import links** (`infrastructure:member`) and **Export links**: load or download the links between technologies and servers or applications as a CSV file or an Excel workbook. See [Import and export links](#import-and-export-links).
- **Change type** (`infrastructure:member`): turns the selected technologies into utilities or applications. See [Changing the type](utilities.md#change-type).
- **Delete** the selected rows (`infrastructure:admin`). The confirmation counts what goes with them: links to servers and applications, contracts, budget lines, projects, incidents and documents.

---

## The technology workspace

The workspace has a header, a properties panel on the right, and eight tabs: **Overview**, **Servers**, **Applications**, **Operations**, **Vulnerabilities** (when vulnerabilities are followed), **Compliance**, **Relations** and **History** (the changes made to the technology, see [Record history](record-history.md)). The **Servers**, **Applications** and **Relations** tabs show a badge with their count. The badge of **Vulnerabilities** gives the number of vulnerabilities to review, in the alerts.

### Header

- **Name**: editable in place.
- **Reference**: click to copy it.
- **Lifecycle**: click to change it. A retired technology is no longer offered when you search for one to link.
- **Family**.
- **Change type** (`infrastructure:member`): see [Changing the type](#changing-type).
- **Delete**, a trash icon (`infrastructure:admin`): the confirmation names what goes with the technology.

### Properties panel

- **Publisher**, **Family** and **Hosting type**.
- **Administration zone**: shown for the technologies of the **Directory and identity** family only. It places a directory service in a zone of your administration model, for example Tier 0 for Entra ID, which runs on no server of yours. The zones come from **IT Landscape > Settings**, and the [Administration zones](administration-view.md) page lists the directory services with their zone. The other technologies take no zone: place the servers that carry them instead. A zone set earlier on a technology of another family stays shown, read only, with a note that the value is no longer used.
- **Replaced by**: the technology that takes over from this one, for example a newer product your teams are moving to.
- **IT owners**: the people responsible for the technology.

Changes save as you make them.

**Values no longer offered**: The family, the hosting type, the lifecycle, the administration zone, the cyber criticality and the recovery wave list the values still offered in [IT Landscape Settings](it-ops-settings.md). A value with **Stop offering** ticked stays on the technologies that already have it, which keep it when they are saved. The other technologies cannot take it, on this page or through Kad. A technology added from the catalog whose family is no longer offered takes the family Other.

#### Hosting type

The hosting type says where the technology runs. The list is the **Hosting types** list of **IT Landscape > Settings**, shared with the locations: **On-prem**, **Colocation**, **Public cloud**, **Private cloud** and **SaaS** by default. Each type is either on premises or in the cloud:

- **On premises** (On-prem, Colocation): the technology is expected on your servers. One that runs on no server shows in the **Missing data** of the [End of support](end-of-support.md#missing-data) report.
- **In the cloud** (Public cloud, Private cloud, SaaS): the provider runs it, for example Entra ID or a managed Kubernetes service. Declare it on the applications that use it.

A type with **Stop offering** ticked stays on the technologies that have it. A type removed from the settings, or a list left without any type in use, shows the technology in the **Missing data** too.

### Overview

**Description**: what the technology is used for.

**Versions**: one line per version you track, with **End of standard support**, **End of extended support** and a **Status**:

| Status | Meaning |
|---|---|
| **Supported** | Standard support ends more than 12 months from today |
| **Ending soon** | Standard support ends within 12 months |
| **Extended support** | Standard support has ended; extended support still runs |
| **Out of support** | Every end date has passed |
| **Date unknown** | No end date recorded |

Support still runs on its end date. With a single date, that date is the end. **Add version** adds a line; hover a line to edit or delete it. Deleting a version used by servers or applications asks first, with the number of servers it is installed on and of applications: those links then show an unknown version.

For a technology whose versions do not come from the catalog, **Suggest versions** saves you the typing. The window lists the versions that published vulnerabilities name, newest first: tick yours, then **Add**. You need the Member level on infrastructure, and a retired technology does not have the button.

**Complete with Kad** adds the versions Kad finds to the same list. They are marked Kad, with a link to the page that names the version when there is one. When web search is on in the [AI settings](ai-settings.md), Kad searches the web. Otherwise it answers from what it knows, and the window says so: check these versions before you add them. Only the name and publisher of the technology are sent. Kad records nothing by itself. The button needs the assistant turned on and your right to use it. On the included model, each request counts as one message.

**Notes**: at the bottom of the tab, free text such as licensing terms or renewal dates.

#### Vulnerability alerts

When vulnerabilities are followed, the versions table chooses which versions count in the vulnerability alerts. A version in the alerts appears on the [Vulnerabilities](vulnerabilities.md) page by default, in the emails and in the counts. A version out of the alerts is still matched with the vulnerabilities: the technology's [Vulnerabilities](#vulnerabilities) section still shows it, and the page shows its rows with its **Alerts** filter.

- **Include in vulnerability alerts**: the switch in the title line of **Versions**, next to **Add version**. It is the setting of the technology. Hover it for a reminder: it applies to the versions without their own setting, to the versions added later, and to the servers and applications that name no version. Changing it replaces the own settings of the versions; when some versions have one, Kadratis asks first and says how many. It shows even when the technology has no version.
- **Alerts** column: a switch per version, for an exception on one version. Hover the information icon of its header for what it does. A small dot next to the switch marks a version with its own setting. Set the switch back to the value of the technology and the version follows the technology again.

New technologies are in the alerts, with two exceptions:

- **Operating systems**: see [Operating systems](#operating-systems).
- **Cloud services run by a provider**: a technology whose [hosting type](#hosting-type) is in the cloud, such as **Public cloud** or **SaaS**, and a catalog entry the provider runs, such as Entra ID. The provider patches an online service, so its vulnerabilities call for no action on your side. A technology in a **Private cloud** stays in the alerts.

On an operating system whose setting nobody has changed, the switch of the technology is on and reads **Include the servers whose exact version is known in vulnerability alerts**. Turn it off to leave out every server, whatever its exact version. Turn it on again to include every server. Kadratis then follows your choice. This default comes from the [IT landscape settings](it-ops-settings.md#vulnerabilities), where your workspace can change it.

Changing the family or the hosting type of a technology later leaves its setting as it is. The switches need the Member level on infrastructure.

#### Versions from the catalog

A version that comes from the catalog shows **Catalog** next to its label, and a technology adopted from the catalog shows an information icon beside **Versions** that says its versions and dates are kept up to date from the catalog. For a software product, the catalog gives the eight most recent versions and the older ones still maintained, such as Java 8, 11 and 17. When the catalog gives no version for the product, the versions table says so, and you add them by hand. Kadratis checks the catalog every day in the cloud. On an on-premise installation, each Kadratis version brings its catalog at start, unless your administrator turns on the daily check in [External feeds](external-feeds.md).

The dates come from two sources. Most products take them from endoflife.date. For the products endoflife.date does not cover, such as Cisco NX-OS, Juniper Junos or Dell PowerStore, Kadratis reads the dates on the publisher's official pages. Each Kadratis version brings these dates up to date.

A version whose dates Kadratis read shows their source under its label: "Source:", the publisher, and the day the dates were verified. The publisher's name links to the page the dates come from. The line stays while both end dates match the catalog. It goes away once you change one of them. When the publisher plans no end of support, as for IBM WebSphere 8.5 and 9.0, both end of support columns say "No end planned by the vendor".

For some products, the catalog has no support dates, because the publisher gives none or because Kadratis has not verified them. The catalog brings these products without versions, so that you can follow their vulnerabilities. Add your versions and their dates yourself. **Suggest versions** helps you add them, without their dates.

A Linux distribution from the catalog shows a line under the table: "This distributor publishes vulnerabilities per package". The line links to the distributor's security tracker, for example the Debian security tracker or Red Hat security updates. There you can see which packages a vulnerability affects and which updates fix it. See [Operating systems](#operating-systems).

The check adds the new versions, CPE product identifiers and CVE.org names of the product, and updates the end of support dates, identifiers and names the catalog changed. It never overwrites a value you changed, and never brings back a version, an identifier or a name you deleted. A version you typed before the catalog knew it is attached to the catalog when the labels match, and its empty dates are filled.

What you typed by hand can join the catalog, with the Member level on infrastructure:

- **A technology without a product**: Kadratis helps you link it. See [Linking a technology to its product](#known-product).
- **Links on a typed version that the catalog has under a close label**: under the versions, for example "On 22.04: 3 servers. The catalog has 22.04 LTS." **Move to 22.04 LTS** moves them with their notes. The decisions and notes on their vulnerabilities follow. A server or an application already linked to the catalog version keeps that link, and the one on the typed version is removed. The link kept then holds both notes, one after the other (the same text once), and takes over the operating system mark. A link keeps its exact version when it is a number of the catalog version. The link kept takes the other's exact version when it has none. When the two differ, it keeps its own and writes the other in its notes. When the two notes are too long together, nothing moves: shorten one first. The typed version stays in the table, and the applications you cannot read stay on it. The history shows the move.

#### Linking a technology to its product { #known-product }

Kadratis looks for the vulnerabilities of a technology only when it knows which published product it is. For a technology typed by hand, a line at the top of the **Overview** and **Vulnerabilities** tabs helps you link it. You need the Member level on infrastructure.

- **Kadratis recognises the product**: it asks, for example "Is it VMware vSphere, by Broadcom?" The line under the question gives a minimum number of published vulnerabilities, and says when the distributor publishes them by package. **Yes** links it. **Another product** opens a search in the catalog and the names of CVE.org.
- **Kadratis finds close names**: the **Vulnerabilities** tab asks "Is it one of these products?" and shows three products at most, from the catalog, CVE.org and the NVD. Each one comes with its publisher, a minimum number of published vulnerabilities and, when there is one, the record that already tracks it. **Choose** links the product. **Another product** opens the search.
- **You took the identifiers off**: Kadratis asks again, on a technology linked to the catalog too. The entry of the catalog and its versions stay on the technology.
- **No name is close**: the tab says "No known product resembles this name: no vulnerability is looked for". **Choose the product** opens the same search.

The close names come from the lists Kadratis already holds. This search uses no AI and sends nothing outside. It is available when vulnerabilities are followed. The **Overview** tab then only says "No product linked: no vulnerability is looked for", with **Choose the product**.

The technology keeps its name, family, hosting type and links. It takes the identifiers of the product, and its publisher when yours is empty. From the catalog, it also takes the versions with their dates, and the description when it is empty. The search for vulnerabilities starts at once.

In the search, a product that one of your records already follows opens that record. When the product you link does not come from the catalog, the notice offers **Undo**, which takes its identifiers back.

Nothing is published under the name of some catalog products, such as Active Directory. Their **Vulnerabilities** tab says "No vulnerability is published under the name of this product."

### Servers

The servers that carry the technology, one row per server and version:

| Column | What it shows |
|---|---|
| **Ref**, **Server** | The server. A cluster shows an icon before its name. Click the row to open it |
| **Environment**, **Operating system** | Taken from the server |
| **Version** | The [exact version](#exact-version) installed when it is recorded, otherwise the version. A dash means the version is unknown |
| **Via** | For a server that carries the technology through another one: the assets it is installed on. The column shows only when the tab has such a row |
| **Notes** | Free text about this installation, for example "cluster node" |

A technology reaches a server in two ways:

- **Installed**: someone linked the technology to this server. You can change the version, the exact version and the notes in place, or remove the row.
- **Through another server**: for a cluster, the technology is installed on its members. For example, SQL Server installed on the nodes of a cluster shows on the cluster in one row per version, with the nodes that carry it under **Via**. It follows the installation: change or remove it on those servers.

The servers that run inside a host carrying the technology, such as the virtual machines of an ESXi host, sit under a closed line at the end of the table, **Hosted assets (n)**. Click it to show them, with their host under **Via**.

**Add** (`infrastructure:member`) opens a search for a server, then the version picker: choose a version, **Version unknown**, or type a new label and pick **Add version "…"** to create it. Each change saves at once.

A retired server stays listed, greyed out and marked "retired", so you can remove its link. It counts nowhere: not in the badge, the total, the list counters or the reports. The badge and the **Total** row count the servers in service the technology is installed on, each once. A cluster and a hosted asset are listed and not counted.

### Applications

The applications that use the technology, one row per application, deployment, server and version. You need to read applications to see this tab; without that right, a single line says so. A Business Contributor sees only their own applications.

| Column | What it shows |
|---|---|
| **Ref**, **Application** | The application. Click the row to open it |
| **Environment** | The deployment, by its [label](applications.md#deployments): its environment alone when it is the only deployment of that environment |
| **Criticality** | The application's business criticality |
| **External** | "Yes" when the application is exposed outside |
| **Server** | The server that carries the technology for this deployment, with its host when it runs inside another server. **Declared** for a row added by hand |
| **Version** | The version used, followed in grey by its exact version when it is recorded. A dash means the version is unknown |
| **IT owner** | The application's IT owners |

An application appears in two ways:

- **Hosted**: one of its deployments runs on a server that carries the technology. Kadratis deduces the row from the servers; change the server or the deployment to change it.
- **Declared**: the application depends on the technology without running next to it, for example an application that signs users in through Entra ID. Change the version in place, or remove the declaration. Removing it withdraws every declared version of that application.

**Add** (`infrastructure:member`) opens a search where you can tick several applications, then asks for their version: pick one, type a new one, or choose **Version unknown**. They are all declared at that version, with the same exact version if you type one. An application already declared at that version takes the exact version you typed. Click the version of a declared row to change it. Disabled applications and deployments do not count.

**Export** downloads the rows as a CSV or Excel file, in the language of your screen.

### Operations

Who to call and how to get help:

- **Support**: the support contacts, with their **Email**, **Phone** and **Role**. **Add contact** opens a short form: choose the **Contact** (required) and give an optional **Role**. A contact that does not exist yet can be created from the list (see [Contacts](contacts.md#creating-a-contact-from-a-contact-field)). A contact is listed once; adding it again keeps its role. Remove a contact with the cross at the end of its row.
- **Support notes**: free text, such as the support contract number, the hotline hours or the escalation path. It saves when you leave the field.

The technology then appears in the **Used by** section of each contact's page.

### Vulnerabilities { #vulnerabilities }

This tab shows when vulnerabilities are followed. It sums up the vulnerabilities, one line per version in use of the technology, in the order of the versions table. The count next to the title is the number of distinct vulnerabilities these lines count.

| Column | What it shows |
|---|---|
| **Version** | The version. A version out of the alerts is greyed and says **Excluded from alerts**. **Version not recorded (potentially concerned)** groups the servers and applications that name no version; this line shows only when there are some |
| **Servers** | How many servers in service have this version recorded on themselves. Clusters and the servers that run inside another one are not counted. See [What Kadratis counts](vulnerabilities.md#what-kanap-counts) |
| **Critical**, **High**, **Medium**, **Low**, **Not rated** | One column per severity: the vulnerabilities still to review. A vulnerability rated **None** counts with **Low**. A dot stands for none left. Hover a header for a reminder |
| **Total** | The vulnerabilities of the severity columns, together |

**See** opens the [Vulnerabilities](vulnerabilities.md) page filtered on the version: on the vulnerabilities its line counts when it has some, on every state otherwise. **See everything on the Vulnerabilities page**, under the table, opens the page on the whole technology, every state.

A question mark beside a version means that its exact number is missing somewhere, for example "3 may already be fixed: enter the exact number". Click the version to go where you enter it. See [Exact number unknown](vulnerabilities.md#exact-number-unknown).

On an operating system, a version can be in the alerts only for the servers whose exact version is known. Its line then counts the vulnerabilities in the alerts. The others, which only concern the other servers, are counted above the table, for example "24 vulnerabilities excluded from alerts": the link opens them.

The versions that no server and no application uses come last, under **Versions nothing uses**, with their published vulnerabilities by severity. They are there for information: they raise no alert, have no state to review and count nowhere, including next to the title. Click the title to fold them: your browser remembers the choice, for every technology.

When the technology or some of its versions are out of the alerts, a line at the top of the section says so: **Excluded from alerts**, **Excluded from alerts, except 2 versions** or **3 versions excluded from alerts**. On an operating system whose setting nobody has changed, the line says **In alerts for the servers whose exact version is known**. With the Member level on infrastructure, **Change** next to it opens the versions table of the Overview tab, where the switches are. See [Vulnerability alerts](#vulnerability-alerts).

Kadratis matches the technology again as soon as its identifiers, CVE.org names, versions, servers or applications change. **Refresh** (`infrastructure:member`) runs the comparison by hand.

"No known vulnerability concerns this software." shows only after a search that succeeded. Otherwise, the section says what is missing:

- "No vulnerability can be looked up: this software has no identifier." With the Member level on infrastructure, **Add one** opens the [identifiers](#vulnerability-identifiers).
- "Searching for vulnerabilities…": Kadratis is reading a new CPE product identifier from the NVD.
- "The search for vulnerabilities could not be completed."
- "The CVE.org feed has not been read yet."
- "Vulnerabilities are looked up by version, and this software has none yet." When published vulnerabilities name it, the sentence gives their number instead: "7 published vulnerabilities name this software. Record a version to know which ones concern you." With the Member level on infrastructure, **Add a version** opens the versions table. **Suggest versions**, beside it, offers versions to tick.
- "No server or application uses this software yet."
- "Retired software: vulnerabilities are not looked up."

#### Vulnerability identifiers { #vulnerability-identifiers }

The **Vulnerability identifiers** group, at the bottom of the **Vulnerabilities** tab, holds the CPE product identifiers and the CVE.org names. Kadratis finds the vulnerabilities of a technology through them. When vulnerabilities are not followed, the group is on the **Overview** tab, under the versions.

The group is folded. Its title says what it holds, for example `2 CPE identifiers · 3 CVE.org names`, or `none`. Click the title to open it. Inside, an icon next to each kind opens the NIST CPE dictionary or cve.org.

The match is made at the level of the technology. Every version of the technology is compared with the vulnerabilities of its identifiers, and a version you add is matched at once. Without an identifier, Kadratis looks up no vulnerability for any version.

**CPE product identifiers**: the names security databases use for this product, in the form `part:vendor:product` (for example `a:microsoft:sql_server`). Kadratis matches them with the published vulnerabilities. A product can have several (vSphere covers vCenter and ESXi). Where to find this value: search the product in the [NIST CPE dictionary](https://nvd.nist.gov/products/cpe/search) and keep its part, vendor and product. Copy them as the NVD writes them, with the backslash before a sign: `a:veeam:veeam_backup_\&_replication`. Most catalog entries come with their identifiers, operating systems included.

**CVE.org names**: the publisher and product names as the publisher writes them in its own vulnerability records, for example publisher `SAP_SE` and product `SAP HANA Database`. Kadratis matches them with the CVE.org list, which also holds the vulnerabilities the NVD has not analysed (see [Vulnerabilities](vulnerabilities.md#how-kanap-finds-them)). The names sit under the CPE product identifiers and show when Kadratis reads the CVE.org list. Each name is listed on its own.

- **Adding a name**: type part of the product name in the search. The list offers the exact names publishers write on their records, each with its number of vulnerabilities and the date of the latest one. Pick one, with an optional version. A name missing from the list cannot be typed in.
- **Suggestions**: the names seen on the vulnerabilities of your CPE identifiers. Each one shows its number of vulnerabilities and the share of those vulnerabilities that carry it.
- **Exact names**: the comparison ignores case and punctuation, and otherwise needs the exact name. A close name does not match, so declare each variant of a product on its own. For example, `Microsoft SQL Server 2008` matches nothing: the records write `Microsoft SQL Server 2008 Service Pack 4 (QFE)`. Pick that name, with the version `2008`.
- **Version**: a version limits the name to the versions of the technology whose label starts with it, for example `2019` for `Windows Server 2019`. When a label starts with several of them, only the longest counts: `2012 R2` gets the name of `2012 R2` and leaves the one of `2012`.
- **From the catalog**: many catalog entries come with their names (Microsoft, Apache, databases and others). The catalog check keeps them up to date like the CPE identifiers, and a name you removed does not come back.

Where to find this value: on [cve.org](https://www.cve.org), open the record of a vulnerability of the product. The name must be the one in its **Product status** section. Changing the names needs the Member level on infrastructure, as for the CPE identifiers.

### Compliance

The same classification as applications, for the technologies that matter to your continuity plans:

- **Criticality**: **Cyber criticality**.
- **Continuity and recovery**: **Recovery wave**, **Recovery time objective (RTO)** and **Recovery point objective (RPO)**.

The levels and waves come from **Classifications and continuity** in [IT Landscape Settings](it-ops-settings.md#classifications-and-continuity). Hover the question mark next to a field for its meaning.

### Relations

The records linked to the technology, one section per kind:

- **Budget lines**: with the amount of the current year in the budget column of your workspace, and a total. A line whose currency has no exchange rate for the year shows its amount in its own currency with a small orange mark, and the total leaves it out. A one-line warning under the table names it. See [Manual rates](currencies.md#manual-rates).
- **Contracts**: reference (`CTR-3`), supplier, end date and yearly amount, with a total per currency.
- **Projects**: status and planned end.
- **Incidents**: severity, status and detection date. Linking an incident needs `incidents:contributor`. A closed or cancelled incident cannot be linked or unlinked.
- **Links and files**: the web links of the technology and its files, one row each with its name, the domain of the link or the size of the file, and the date it was added. Click a link to open it in a new tab, or a file to download it. With the Member level on infrastructure, **Add link** and **Attach file** add a row, and files can also be dropped on the section. Hover a row to edit a link or to remove a row. Removing a link shows a message and offers **Undo**, which creates the link again. Deleting a file asks for confirmation. An address typed without `http://` or `https://` gets `https://`. Any other scheme is refused.

A section appears only if you can read its module. **Add** (`infrastructure:member`) opens a search in place; the cross at the end of a row removes the link.

---

## Linking a technology to a server

You can record that a server carries a technology from either side:

- From the technology: **Servers** tab, **Add**, then choose the server and the version.
- From the server: **Operations** tab of the asset, **Technologies** section, **Add**, then choose the technology and the version. See [Assets](assets.md#operations).

Record the technology on the server where it is installed: the host for a hypervisor, each domain controller for Active Directory, the database server for SQL Server. The servers that run inside it, and the cluster of those servers, then show it without further work. A cloud technology, such as Entra ID, runs on none of your servers: declare it on the applications instead.

### Version labels { #version-labels }

A version label typed in a version picker, written in an import file or given to Kad finds a version of the technology:

- the version with the same label, whatever the case;
- otherwise, the only version whose label starts with the typed one followed by a space: `22.04` finds `22.04 LTS`;
- otherwise, the only version whose label starts the typed one, followed by a space: `2022 Datacenter` finds `2022`. When several versions answer, the longest label wins: `2012 R2 Datacenter` finds `2012 R2`.

In the last two rules, the words that follow the shorter label hold no digit, since they name an edition: `11` does not find `11 SP1`, and `2012` does not find `2012 R2`.

When no version answers, or several, the label is created as a new version. `22.04.3 LTS` is created as written. An import lists each match of the last two rules with its other matches, and **Undo** creates the version as written. See [Names of records](csv-files.md#names-of-records).

### Exact version { #exact-version }

A version such as 13.2 names a branch, and fixes come out under a longer number, such as 13.2.9. The link between a technology and a server or an application can hold that number: its exact version. It is optional, and Kadratis then judges the vulnerabilities on it. See [Exact version](vulnerabilities.md#exact-version).

Everywhere a link is listed, the exact number takes the place of the version it says: `2.4.52-1ubuntu4.6` instead of 2.4. The version stays on hover, and it is the one the support dates follow. A number that does not say its version, such as a build of Windows, stands beside it in grey: 2022 `10.0.20348.2000`. An inventory fills in a number that is missing. A number you typed stays, and the import asks you when it reads another one.

- **By hand**: open the version picker of the link, on the technology, the server or the application. Type the number in **Exact version**, above the list of versions, then press Enter or click outside the picker. Escape changes nothing. Empty the field to clear the number. A full number typed in the search field above it is taken the same way: `13.2.9` is offered with its version, 13.2. When you add a link, type the number before you pick the version.
- **By file**: use the `installed_version` column of the [links files](#import-and-export-links). For the operating system of a server, the [assets file](assets.md#csv-importexport) has the `operating_system_installed_version` column. An empty cell keeps the stored number, and `-` clears it.
- **Through Kad**: ask, for example, "Set the exact version of PostgreSQL on AST-12 to 16.4". The change comes as a preview that you approve.

When you change the version of a link, its exact version stays if it belongs to the new version. Otherwise Kadratis clears it: 13.2.9 goes away when the link moves to version 14.1. It also goes away with **Version unknown**. A number you type along with the new version is kept, and so is one recorded before you knew the version, unless it belongs to another version.

When a number does not look like one of the version already recorded, or of the version you type, such as 17.2 on version 16, one line says so under the field. Kadratis saves it all the same. The file import and Kad's preview say it too.

---

## Import and export links

The technologies list loads and downloads links in bulk, one link per row of a CSV file or an Excel workbook. Two files exist:

- **Servers and technologies**: the technologies installed on each server.
- **Applications and technologies**: the technologies each application declares. Applications hosted on a server that carries a technology are deduced from the servers, so the file leaves them out.

Click **Import links** or **Export links** in the toolbar, then pick the file. The export offers the data, in CSV or Excel, or an empty CSV template. The general rules of import files apply: encoding, separator, yes and no in four languages, at most 20,000 rows. See [CSV and Excel files](csv-files.md).

**Permissions**:

- Export the servers file: `infrastructure:reader`.
- Import the servers file: `infrastructure:member`.
- The applications file also needs the right to read applications. A Business Contributor exports and imports links of their own applications only.

### Columns

| Column | Meaning |
|---|---|
| `asset_reference`, `asset_name` | The server (servers file). The reference (`AST-12`) is read first. Without it, the name finds the server, and a name shared by two servers is an error. A reference and a name that point to two different servers are an error too |
| `application_reference`, `application_name` | The application (applications file), by its reference (`APP-4`) first, then by its name |
| `technology_reference`, `technology_name` | The technology, by its reference (`TEC-3`) first, then by its name |
| `version` | The version label. An empty cell means the version is unknown |
| `installed_version` | The [exact version](#exact-version) installed, such as `13.2.9`, 100 characters at most. An empty cell keeps the stored one, and `-` clears it. The report warns you when the number looks like one of another version |
| `operating_system` | Servers file only. Whether the technology is the server's operating system: see below |
| `notes` | Free text about the link |
| `source` | Where the link comes from: manual entry, import, assistant, agent or Netbox. The export writes it; the import ignores it |

A file needs only the server or the application and the technology, each by its reference or its name. A column the file leaves out is never written.

The `operating_system` column takes three values:

- **yes**: the link becomes the server's operating system. The import refuses the row when the technology is not of the **Operating system** family, when the server is a cluster that has members, or when the server already has another operating system.
- **no**: the link is never marked.
- **Empty**: a new link follows the rule of the server page. A technology of the **Operating system** family becomes the server's operating system when the server has none yet and is not a cluster. The preview says so on the row.

The import never removes the operating system mark from a link.

### What an import does

**Preflight check** reads the file and lists what the load would do, with any error by row. A file with one error loads nothing.

- A link is a server or an application, a technology and a version: a row with another version adds a second link. The same link twice in one file is an error.
- Each row adds a link or updates an existing one. Links missing from the file stay as they are: the import never deletes a link.
- An existing link keeps where it comes from, unless the file changes the exact version of a link that nobody recorded by hand. Its notes and its exact version change when their cell holds a different text, an empty cell leaves them as they are, and `-` clears them. `-` in any other column refuses the row. See [Empty cells and `-`](csv-files.md#empty-cells-and-clearing).
- A new link is marked as coming from an import, with the file name.
- The technology must already be in your list. Adopt it from the catalog or create it first.
- The server, the application and the technology are found by their names as described in [Names of records](csv-files.md#names-of-records). A name that several records share is an error.
- A version label follows the rule of [Version labels](#version-labels). A version you do not track yet is created on the technology. The preview names it.

A large file takes some time to load, and holds the links of its technologies until it finishes. Several smaller files are easier on the people working at the same time.

---

## Where technologies appear

- **Applications**: the **Technologies** section of the Operations tab lists what an application depends on. See [Applications](applications.md#operations).
- **Assets**: the **Technologies** section of an asset's Operations tab lists what the server carries, its operating system first. See [Assets](assets.md#operations).
- **Contracts**, **budget lines** and **incidents**: a **Technologies** field in their Relations tab, for users who can read the infrastructure.
- **End of support** report: the versions that reach their end of support, operating systems included, what they touch, and the projects, requests and tasks that deal with them. See [End of support](end-of-support.md).
- **Vulnerabilities**: the known vulnerabilities of the versions in use, and the servers and applications they reach. See [Vulnerabilities](vulnerabilities.md).
- **Administration zones**: the directory services with their zone, and the servers that carry a directory technology outside the most sensitive zone. See [Administration zones](administration-view.md).
- **Contacts**: the **Used by** section of a contact lists the technologies it supports. See [Contacts](contacts.md#where-contacts-are-used).
- **Search**: the global search and the assistant's `@` mentions find technologies by name and by reference (`@TEC-4`).

## Changing the type { #changing-type }

A record created as an application may really be a technology, for example a database engine or a directory. A technology may really be a [utility](utilities.md), or an application your teams manage. Open the record and use **Change type**, or tick several records in the list. The versions, the servers and the vulnerabilities with your decisions stay. An operating system stays a technology. See [Changing the type](utilities.md#change-type) for what moves and what is lost.

## Ask the assistant

[Kad](ai-assistant.md) reads the technologies with the same rights as this page, including the files attached to one (name, type, size and the date it was added). Ask, for example: "Who is responsible for TEC-3?", "Which web links does PostgreSQL have?", "Which files are attached to TEC-3?", "Are vulnerability alerts on for TEC-3?" or "Which technologies are out of support?" It also reads the two proposals of [Versions from the catalog](#versions-from-the-catalog) and, when vulnerabilities are followed, what was searched for a technology and the published vulnerabilities of the versions nothing uses. It also reads where an exact number is missing, and which vulnerabilities it may settle.

With the Member level on infrastructure, Kad also writes, and every change comes as a preview that you approve:

- Adopt a catalog entry, complete a technology of the same name typed by hand, link one typed by hand to its product, from the catalog or from CVE.org, or create a technology the catalog does not know. When only CVE.org knows the product, Kad finds its published name and creates the technology with it, so its vulnerabilities are followed at once. For a catalog entry already in your technologies, even renamed, Kad prepares no second technology: it names yours with its reference and current name, and offers to open or change it.
- Change the fields of the technology.
- Link it to servers and applications, or remove these links. An operating system is recorded on the server's page.
- Move the links of a typed version to the catalog version, as the **Move to** button of this page does, for an operating system too. The preview names both versions and counts the servers and applications. A move cannot be undone.
- Add versions and change their labels, dates and notes.
- Add or remove IT owners, business owners and support contacts.
- Add, change or remove web links.
- Record, change or clear the exact version of the technology on a server or an application. For the operating system of a server, Kad changes it on the server's record.
- Turn vulnerability alerts on or off, for the technology or one version.
- Change its type, for example to a utility.

Kad names the family, lifecycle and other list values in your language, and refuses a value that matches more than one. It refuses a name shared by two users or two contacts, and two links with the same address. Ask, for example: "Adopt PostgreSQL from the Kadratis catalog", "Add version 17 to TEC-3", "Add Camille Roux as business owner of PostgreSQL", "Add the contact Oracle Support to the support of TEC-3", "Add the release notes link https://www.postgresql.org/docs/release/ to PostgreSQL" or "Exclude version 14 of TEC-3 from the alerts".

Adding a support contact also needs the right to read contacts. Removing one does not. Kad adds only active users as owners, and removes an owner even when the account is disabled. A contact without a name cannot be added: give it a name in Contacts first. When Kad completes a technology typed by hand, it changes only the fields that differ, and stops if one of them changed on the screen after the preview.

Deleting a technology or a version, attachments, CPE identifiers and CVE.org names, and the matching of vulnerabilities stay on this page.

## Tips

- **Start from the catalog**: you get the versions and their end of support dates without typing them.
- **Track major versions**: one line per major version (2019, 2022) is enough to follow support.
- **Name the owners**: the IT owners are the people to call when a version reaches its end of support. They also receive the email about new critical vulnerabilities.
- **Fill in the CPE product identifiers and the CVE.org names**: without either, Kadratis cannot match the technology with the published vulnerabilities.
- **Record the version on each server**: an unknown version is potentially concerned by every vulnerability of the product.
