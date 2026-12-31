# IT landscape settings

The **IT landscape settings** page lets you customize the dropdown values used throughout IT Landscape. These lists control what options appear when users create or edit Applications, Interfaces, Assets, Connections, and Locations. Changes here apply to all users in your workspace.

For map readability, **Entities** and **Server roles** also include a **Graph tier** field used by the Connection Map's role-based placement.

## Where to find it

- Module: **IT Landscape**
- Path: **IT Landscape → Settings**, the last entry of the menu
- Permissions:
  - You need at least `settings:reader` to view the **Lists** and **Vulnerabilities** tabs.
  - You need `settings:admin` to change values.
  - You need `infrastructure:admin` to see the **Netbox** and **GLPI** tabs.

You only see the tabs your permissions allow. If you don't see the **Settings** entry in the IT Landscape drawer, ask your administrator to grant you the appropriate permissions. Other screens call this page the IT settings.

## How the page is organized

The page has four tabs, each with its own address, so a link or a bookmark opens the right one:

- **Lists** (`/it/settings/lists`) holds the dropdown values described on this page.
- **Vulnerabilities** (`/it/settings/vulnerabilities`) says which operating systems count and which emails go out. It shows when vulnerabilities are followed. See [Vulnerabilities](#vulnerabilities).
- **Netbox** (`/it/settings/netbox`) shows the last synchronisation and says which Netbox roles, sites, operating systems and clusters match yours. You review the objects and update Kadratis on [Inventory import](inventory-import.md#netbox). See [Netbox synchronisation](netbox.md).
- **GLPI** (`/it/settings/glpi`) shows the last reading of GLPI and says which of your locations each place of GLPI is. See [Locations](inventory-import.md#locations).

`/it/settings` opens the first tab you may see. The former address `/it/settings?tab=netbox` opens the **Netbox** tab. `/it/netbox` opens the review, on **Inventory import**.

Changes save on their own. One indicator in the page header says whether they are saving, saved or not saved. When a list is refused, the reason shows under that list and the list goes back to its saved values.

On the **Lists** tab, lists are grouped into five collapsible sections:

1. **Classifications and continuity**
2. **Locations**
3. **Servers & connections**
4. **Apps, services & interfaces**
5. **Incidents**

The lists of the technologies are in two sections: **Technology families** and **Administration zones** under **Servers & connections**, **Hosting types** under **Locations**.

Within a section, lists are sorted by name, except the four catalogs of **Classifications and continuity**, which keep their business order. Each list appears as an expandable panel with a short hint that says where its values are used (for example, *Applications / Category selector*). When the values alone do not say what a list is for, an information icon beside its name says it on hover. Click a panel header to expand it and see the values. Only one section loads its content when you first expand it, which keeps the page fast even when you have many lists.

### Editor controls

Each list is a table: the name, the list's own columns, **Stop offering**, then two icons per row, **Translate** and **Delete**. Subnets have no name: a subnet is known by its location and its CIDR, and has no **Translate** icon.

- **Add an item**, under the table, adds a row at the bottom of the list with the cursor in its name. Its name field shows an example for that list. A row left empty is never saved.
- Values keep the order you see. Kadratis does not sort them.
- A typed name saves shortly after your last keystroke, or when you leave the field. A ticked box or a choice saves at once. Nothing saves while a row of the list breaks a rule below.
- Administration zones and the classification catalogs have a handle at the start of each row: drag a row by it to move it. With the keyboard, focus the handle, press Space, move with the arrow keys and press Space again.
- A value that cannot change shows as a line of text, without a box or an icon.

For long lists (more than 25 rows), the table virtualizes rows, showing about 20 at a time with smooth scrolling and sticky headers.

### Names are the identity of a value

You only ever see and type **names**. Kadratis generates a stable internal code from the name when a value is first saved and keeps it forever, so renaming a value never breaks the records that use it. The code is visible to integrators in the API and can be used in imported files, but the export writes names and the import accepts either.

Because names identify values, a few rules apply within a list:

- every value needs a name (an asterisk marks the **Name** column), and two values cannot have the same name (case does not matter), in the list or as shown in your language;
- a name cannot be identical to the internal code of another value in the same list;
- names of **Access methods** cannot contain a comma or a semicolon, because the export lists them in one comma-separated cell.

A list that breaks one of these rules is not saved until you fix it; the row shows what is wrong.

### Removing a value

**Delete** (the bin icon) deletes a value that nothing uses, without asking. When records still reference the value, Kadratis shows how many (applications, assets, interfaces, connections, sites, incidents, subnets…), with a link to the filtered list where a list can be filtered on that field, and offers **Stop offering** instead: the value stays visible on the records that already use it and is no longer proposed for new ones. The dialog's **Stop offering** button ticks the box for you. A value in use is never removed, even through the API.

Built-in values that Kadratis manages itself (the four lifecycle statuses, the Workgroup and N/A domains) cannot be edited or removed: they are marked **Built-in**. Default network zones and asset types, and the cloud provider Other, can be edited and retired but not removed: the server would add them back.

### Translating your values

A list shows each value under the name the rest of Kadratis shows in your language: the translation your workspace typed for that language, else the translation shipped with Kadratis while the value keeps its shipped name, else the name itself. A French-speaking user sees the shipped Guest network zone as "Invités", here as on the records.

Typing a new name in the list makes it the base name of the value. The translation your workspace typed for your language goes, so that the field keeps what you typed; the translations of the other languages stay. Typing the name Kadratis ships for a shipped value in your language gives the value back its shipped name and its shipped translations.

The **Translate** icon opens the languages of the value: the base name (and the description, for administration zones and classification levels) and one field per language. A field left empty shows what is displayed instead, a shipped translation included. The icon stands out when the value has a translation your workspace typed. Saving translations never changes the base text, and a translated name can be used in CSV files and the API like the name itself, which is why it must not duplicate another value of the list.

### Restore the default lists

**Restore the default lists**, in the header of the **Lists** tab, puts the lists back to the values shipped with Kadratis, after a confirmation. It needs `settings:admin`. Edits not yet saved are saved first.

- Each shipped value comes back with its shipped name and translations, offered again, even if you renamed or retired it; a shipped value you deleted comes back too, unless a value you keep now has its name. The translations your workspace typed for it go.
- A value you added stays when records use it, as it is, after the shipped values and in its former order. A value you added that nothing uses goes. Subnets stay only when assets use them, with the network zones they need.
- An administration zone you added and kept comes last, as the least sensitive: move it to its place. A kept classification level becomes the least critical, a kept recovery wave the last one.
- A shipped name that would clash with a value you keep stays as it is now.

Records never change: they keep their values.

---

## Locations

### Cloud providers

Cloud providers used by servers and locations (e.g., AWS, Azure, GCP).

Other is a built-in value. It can be retired but not removed, and a saved list that leaves it out gets it back. AWS, Azure and GCP can be removed.

**Columns**: Name, Stop offering

**Where used**:
- Assets workspace → properties panel → **Cloud provider** (read-only, derived from the location)
- Locations workspace → Overview tab → **Cloud provider** (when hosting type is cloud)

### Hosting types

Where locations and technologies are hosted. Defaults: On-prem, Colocation, Public cloud, Private cloud, SaaS.

**Columns**: Name, Category (**On-prem / colocation** or **Cloud / SaaS**), Stop offering

**Where used**:
- Locations workspace → Overview tab → **Hosting Type** field
- Technologies workspace → properties panel → **Hosting type**, and the new technology window. See [Technologies](technologies.md#hosting-type).

A type a technology uses cannot be removed: tick **Stop offering** instead.

The category determines which fields appear when editing a Location:
- **On-prem / colocation** shows Operating Company and Datacenter fields
- **Cloud / SaaS** shows Cloud Provider, Region, and Additional information fields

---

## Servers & connections

### Administration zones

The zones of your administration model. Kadratis ships the three tiers of the tiered administration model, a recognized practice:

- **Tier 0 (core of trust)**: directories such as Active Directory or Entra ID, PKI, identity administration tools, and the systems that host them.
- **Tier 1 (servers and applications)**: business servers, applications, databases and middleware.
- **Tier 2 (workstations)**: user workstations and devices.

Rename them, add your own or retire them to match your administration policy or your privileged access model. The three tiers appear as long as the list has never been saved. Once it has been saved, even empty, Kadratis no longer adds them: add them yourself if you need them.

The order of the list matters: the first zone is the most sensitive. Drag a row by its handle to move it. A new zone is added at the bottom, as the least sensitive: move it to its place. A shipped zone shows its name and its description in your language until you change them. The [Administration zones](administration-view.md) page shows the zones in this order and checks the assets against the first zone still offered.

**Columns**: Name, Administrator group, Description, Stop offering

- **Administrator group**: the directory group or the team that administers the zone, for example "Domain admins".

**Where used**:
- Assets workspace → properties panel → **Administration zone**
- Technologies workspace → properties panel → **Administration zone**, for the technologies of the **Directory and identity** family
- **IT Landscape > Administration zones**, which counts the assets and directory services of each zone, runs the control points and assigns zones in bulk. See [Administration zones](administration-view.md).

A zone no longer offered stays on the technologies and assets already placed in it.

### Technology families

What kind of technology each one is: database, hypervisor, directory and identity, and so on. The technologies list and the reports group technologies by family, and the [Administration zones](administration-view.md) page finds the directory services through the **Directory and identity** family.

**Columns**: Name, Stop offering

**Where used**:
- Technologies workspace → header and properties panel → **Family**, and the new technology window

The **Operating system** family marks the operating systems: a technology of that family added to a server without one becomes its operating system. See [Technologies](technologies.md#operating-systems).

The default list has a **Network** family for switches, routers and load balancers, and a **Security** family for firewalls and VPN gateways. **Security** was called **Network and security** before. A list you already changed keeps its families and their names. A network product adopted from the catalog then goes to the former **Network and security** family.

### Connection types

A two-level catalog (category and entry) of connection protocols, with typical ports.

**Columns**: Name, Category (e.g., Database, Remote Access), Typical ports, Stop offering

**Where used**:
- Connections workspace → **Connection Type** selector

The **Typical ports** field is free text: you can enter single ports (`443`), lists (`80, 443`), ranges (`9101-9103`), or a word like `multiple`. The shipped custom types have no fixed port: their field is empty, and the port is given on each connection.

A shipped category, and the shipped ports written in words (such as `multiple`), show in your language. Typing them in your language keeps them shipped.

Default categories include: Application, Authentication, Backup, Database, Email, File Sharing, File Transfer, Messaging, Monitoring, Network Services, Remote Access, Replication, Storage, VPN / Tunnel, Generic.

### Domains

Active Directory or DNS domains for assets. Built-in entries cannot be modified. The DNS suffix is used to compute the fully qualified domain name (FQDN) for each asset.

**Columns**: Name, DNS suffix, Forest, Number of accounts, Number of computers, Trusts, Stop offering

- **Forest**: the Active Directory forest of the domain, as shown in Active Directory Domains and Trusts.
- **Number of accounts** and **Number of computers**: the numbers of user accounts and computers in the domain, as counted in Active Directory Users and Computers or by a count of the user and computer objects of the domain. Whole numbers only.

Hover the **Forest**, **Number of accounts** and **Number of computers** headers to see where to find each value.
- **Trusts**: the button shows how many trusts the domain has. Click it to list the other domains it has a trust with, as shown in Active Directory Domains and Trusts. **Add a trusted domain** adds one; choose its **Direction**: **outgoing** (this domain trusts the other one, whose accounts can reach its resources), **incoming** (the other domain trusts this one) or **two-way** (both). The dialog also shows, read only, the trusts declared on other domains toward this one. The button appears once the domain is saved, and needs at least one other domain in the list.

**Where used**:
- Assets workspace → Network tab → **Domain** selector
- Assets workspace → Network tab → **FQDN** (auto-computed from hostname + DNS suffix)
- **IT Landscape > Administration zones**: domains grouped by forest, with their trusts, counts and domain controllers. See [Administration zones](administration-view.md#directory-services-and-domains).

**System entries** (cannot be modified or deleted, and shown as a line of text):
- **Workgroup**: For standalone assets not joined to a domain
- **N/A**: For asset types where domain membership doesn't apply (e.g., network devices, racks)

**Auto-fill behavior**: When adding a new domain, the DNS suffix auto-fills from the name you enter until you edit it yourself.

**Example**: A domain named "Corporate AD" with DNS suffix `corp.example.com` would produce an FQDN of `hostname.corp.example.com` for an asset with hostname `web-server-01`.

### Entities

Endpoints used in connections and maps (e.g., Internal Users, Internet, Partner Networks, External Systems). The graph tier sets their default placement on the map.

**Columns**: Name, Graph tier, Stop offering

**Where used**:
- Connections workspace → **Source Entity** and **Target Entity** fields
- Connection Map → entities appear as flow endpoints and use their graph tier for vertical placement (default entities are Top)

### Graph tier values

The graph tier controls the preferred vertical band in Connection Map when **Role-based placement** is enabled:

- **Top**: Most user-facing or external endpoints
- **Upper**: Upper application/service layer
- **Center**: Neutral/default middle layer
- **Lower**: Supporting infrastructure
- **Bottom**: Data/storage-heavy endpoints

### IP address types

Types of IP addresses for assets. Useful for distinguishing between different network interfaces like host IPs, management interfaces, and storage networks.

**Columns**: Name, Stop offering

**Default values**: Host, IPMI, Management, iSCSI

**Where used**:
- Assets workspace → Network tab → **IP Addresses** section → **Type** dropdown

Assets can have multiple IP addresses, each with its own type. For example, a physical server might have:
- A **Host** IP for application traffic
- An **IPMI** IP for out-of-band management
- An **iSCSI** IP for storage network connectivity

### Network zones

Network zones used to categorize subnets and describe connectivity (e.g., LAN, DMZ, Industrial LAN, WiFi, Public Cloud, Guest, Management, Storage, VPN).

**Columns**: Name, Stop offering

**Where used**:
- Subnets list → **Network Zone** selector
- Assets workspace → Network tab → **Network Zone** (auto-populated when subnet is selected)

### Subnets

Define network subnets with CIDR notation and optional VLAN assignments. Each subnet belongs to a network zone and to a location.

**Columns**: Location, CIDR, VLAN (1-4094), Network zone, Description, Stop offering

**Where used**:
- Assets workspace → Network tab → **Subnet** selector

**Validation rules**:
- each subnet needs a location and a network zone
- CIDR must be valid IPv4 notation (e.g., `192.168.1.0/24`)
- VLAN numbers must be whole numbers between 1 and 4094
- CIDR and VLAN numbers are unique per location (same values can exist at different locations)

The field that breaks a rule is marked in red as you type, with the rule under its column, and the list saves once every row follows them. A new subnet starts at the first location, in the LAN zone, with the cursor in its CIDR.

**Auto-population**: When you select a subnet on an Asset, the Network Zone is automatically populated from the subnet's configuration.

### Server roles

Roles assigned to servers when linking app instances (e.g., Web server, Database server, Worker). The graph tier sets their placement on the connection map.

**Columns**: Name, Graph tier, Stop offering

**Where used**:
- Applications workspace → Servers tab → **Role** dropdown when linking an asset to an instance
- Connection Map → role-derived placement band for servers and clusters

Default built-in examples:
- `web`, `proxy` → **Top**
- `app`, `cloud-service` → **Upper**
- `db` → **Bottom**

### Asset types

Logical types for servers and infrastructure assets (e.g., Physical server, Virtual machine, Container, Serverless, Appliance). Physical assets can track hardware and support information.

**Columns**: Name, Physical, Stop offering

**Where used**:
- Assets workspace → properties panel → **Asset type** field
- Netbox synchronisation → **Mappings** → **Netbox roles > Asset type** (see [Netbox synchronisation](netbox.md))

---

## Apps, services & interfaces

### Access methods

Methods by which users access applications (e.g., Web, Mobile, VDI).

**Columns**: Name, Stop offering

**Default values**: Web, Locally installed application, Mobile application, Proprietary HMI (industrial interface), Terminal / CLI, VDI / Remote Desktop, Kiosk

**Where used**:
- Applications workspace → Technical & Support tab → **Access Methods** multi-select field

**Tip**: Customize access methods to match how your organization categorizes application access. For example, add "Citrix" or "Thin Client" if those are common access patterns in your environment.

### Application categories

Categories that describe the primary purpose of each application or service.

**Columns**: Name, Stop offering

**Default values**: Line-of-business, Productivity, Security, Analytics, Development, Integration, Infrastructure

**Where used**:
- Applications workspace → Overview tab → **Category** field
- Applications list → **Category** column and filter

**Tip**: Customize categories to match your organization's terminology. For example, rename "Line-of-business" to "Business Applications" if that's how your team refers to them.

### Classifications and continuity

The first section of the **Lists** tab holds the levels used to classify applications, and technologies in their Compliance tab. It has one list per catalog, in this order, each saved on its own:

- **Business criticality**: the levels an application can be assigned. Each level has a name, a description shown under the name when choosing a level, an optional **maximum tolerable downtime** in whole minutes (empty means no limit), and **Stop offering**. The downtime documents the level and triggers a warning on an application whose RTO reaches it; it is an attribute of the level, not a value entered on applications.
- **Cyber criticality**: independent consequence levels.
- **Data confidentiality**: the data classes catalog, with descriptions.
- **Recovery waves**: ordered restoration stages. The order does not represent severity or a time estimate.

**Order is the position in the list.** Severity catalogs are listed from the most critical level at the top to the least critical at the bottom; recovery waves in restoration order. Drag a level by its handle to move it; the position drives the sort order of lists, the "highest level" rule used by interfaces and connections, and the order of the pickers. **Add an item** adds a level at the bottom. A catalog holds 100 levels at most.

Each catalog keeps at least one level offered: the **Stop offering** box of the last one cannot be ticked, and its deletion is refused.

**Changing the catalog never changes applications.** An application stores the code of its level. Renaming a level, editing its description or downtime, and reordering the catalog leave every application on the same level and do not invalidate reviews. A level still used by an application, interface or connection cannot be removed; tick **Stop offering** instead: it stays visible on existing records and is no longer proposed for new ones.

Codes are generated from names and never shown; the naming rules above apply.

The business levels also power operational criticality on interfaces and connections. Missing derived inputs are marked incomplete; they are not treated as the lowest level.

#### Data confidentiality

The **Data confidentiality** list holds the data classes used by applications and interfaces. Kadratis ships four levels (Public, Internal, Confidential, Restricted); like the other levels, they can be renamed, retired, or deleted while nothing uses them.

**Where used**:
- Applications workspace → Compliance tab → **Data Class** field
- Interfaces workspace → properties panel → **Data Class** field
- Applications list → **Data Class** column

### Integration patterns

Integration patterns used by interface jobs (e.g., REST API, File batch, Queue, DB staging).

**Columns**: Name, Stop offering

**Where used**:
- Interface jobs → **Pattern** field

### Interface authentication modes

Authentication modes of interface jobs (e.g., Service account, OAuth2, API key, Certificate).

**Columns**: Name, Stop offering

**Where used**:
- Interface jobs → **Authentication mode** field

### Interface data categories

Business data categories for interfaces (e.g., Master Data, Transactional, Reporting, Control).

**Columns**: Name, Stop offering

**Where used**:
- Interfaces workspace → **Data Category** field

### Interface data formats

Data formats for interface jobs (e.g., CSV, JSON, XML, IDoc, Binary).

**Columns**: Name, Stop offering

**Where used**:
- Interface jobs → **Output format** field

### Interface protocols

This catalog stores protocol names such as HTTP/REST, gRPC and SFTP.

**Columns**: Name, Stop offering

**Where used**:
- Only the settings page uses this list. Editing it leaves interface instances unchanged.

### Interface trigger types

Trigger types for interface jobs (e.g., Event-based, Scheduled, Real-time, Manual).

**Columns**: Name, Stop offering

**Where used**:
- Interface jobs → **Trigger type** field

### Interface types { #interface-types }

Your own classification of interfaces. The field is optional. You can rename, add and remove any value; a value in use cannot be deleted.

**Columns**: Name, Stop offering

**Default values**: Internal, Intragroup, Customer, Supplier, Bank, Regulatory, Provider, Technical

**Where used**:
- Interfaces workspace → **Interface type** field
- Interfaces list → **Interface type** column and filter
- Interface map → **Interface type** filter

### Lifecycle statuses

Shared lifecycle options for applications, app instances, interfaces, interface instances, and servers.

**Columns**: Name, Stop offering

**Built-in statuses**: Proposed, Active, Deprecated and Retired are lines of text in your language, marked **Built-in**. They cannot be renamed, retired or deleted. The statuses you add are edited like any other value.

**Where used**:
- Applications, App Instances, Interfaces, Interface instances, Assets → **Status** and **Lifecycle** fields

---

## Incidents

### Incident categories

Categories used to classify entries in the incident register.

**Columns**: Name, Stop offering

**Where used**:
- Incidents → **Category** selector

---

## Vulnerabilities { #vulnerabilities }

The **Vulnerabilities** tab holds seven settings for the whole workspace. Each choice is saved as soon as you make it.

| Setting | What it does | Default |
|---|---|---|
| **Operating systems** | When the vulnerabilities of a server's operating system are counted and sent by email. **When the exact version is known**: for the servers whose exact version is recorded and comparable, such as Windows Server. **Always**: for every server, Linux included. **Never**: for no server | **When the exact version is known** |
| **Severity** | The lowest severity sent by email: **Critical**, **High**, **Medium** or **Low** | **High** |
| **Vulnerabilities to confirm** | Whether the emails include the vulnerabilities the known version or the sources cannot settle. Their **Match** column starts with "To confirm" | On |
| **Notify when nobody is responsible** | The people who receive the emails about technologies and application software without an IT owner whose account is enabled. Each person must be able to read the infrastructure and have email notifications on. No email goes out for utilities or Linux packages | Nobody |
| **Kad checks each import** | Whether Kad answers what it can of the questions after each [inventory import](inventory-import.md#kad). Off, it checks when you ask. It shows when your workspace has the assistant | On |
| **Record the utilities read in the inventory** | Whether the [inventory import](inventory-import.md#utilities) records common tools such as Chrome, 7-Zip or agents. Off, it leaves the new ones aside, and your current records stay | On |
| **Include the utilities in vulnerability alerts** | Whether the vulnerabilities of your [utilities](utilities.md#alerts) count in the lists, on the records and on the dashboard. Off, they stay visible on the record of each utility and on the Vulnerabilities page | Off |

**Operating systems** applies to the operating systems whose alerts nobody has set. When someone has included or excluded an operating system or one of its versions, that choice stays. See [Servers whose exact version is known](vulnerabilities.md#known-servers).

**Include the utilities in vulnerability alerts** applies to the utilities whose alerts nobody has set. When someone has used the switch of a utility or of one of its versions, that choice stays. Turning the setting on announces nothing published before.

**Severity**, **Vulnerabilities to confirm** and **Notify when nobody is responsible**, under **Email notifications**, change the emails only. The Vulnerabilities page and the counts stay the same. A vulnerability known to be exploited is always sent. See [Email notifications](vulnerabilities.md#email-notifications).

---

## How changes affect existing data

- **Existing records keep their value**: Renaming only changes what users see, not the underlying data.
- **Values no longer offered** (**Stop offering** ticked):
  - Remain valid for records that already use them.
  - Are hidden from dropdowns when creating new records.
  - Still appear during edits if the record already uses that value.
- **New values** become immediately available in the relevant dropdowns and are validated server-side.

This approach lets you evolve your taxonomy over time without breaking existing records.

---

## Quick reference: which list powers which field

| List | Where it's used |
|------|-----------------|
| **Access methods** | Applications (Technical & Support tab → Access Methods) |
| **Application categories** | Applications (Category) |
| **Administration zones** | Assets (properties panel → Administration zone), Technologies of the Directory and identity family (properties panel → Administration zone), Administration zones page |
| **Cloud providers** | Assets (Provider), Locations (Cloud provider) |
| **Connection types** | Connections (Connection Type) |
| **Domains** | Assets (Network tab → Domain, FQDN), Administration zones page |
| **Entities** | Connections (Source/Target Entity), Connection Map (graph tier placement) |
| **Hosting types** | Locations (Overview), Technologies (Hosting type) |
| **Integration patterns** | Interface jobs (Pattern) |
| **Interface authentication modes** | Interface jobs (Authentication mode) |
| **Interface data categories** | Interfaces (Data Category) |
| **Interface data formats** | Interface jobs (Output format) |
| **Interface protocols** | Settings only |
| **Interface trigger types** | Interface jobs (Trigger type) |
| **Interface types** | Interfaces (Interface type) |
| **Incident categories** | Incidents (Category) |
| **IP address types** | Assets (Network tab → IP Addresses → Type) |
| **Lifecycle statuses** | Applications, App Instances, Interfaces, Interface instances, Assets |
| **Network zones** | Subnets (Network Zone), Assets (auto-populated from subnet) |
| **Subnets** | Assets (Network tab → IP Addresses → Subnet selector) |
| **Server roles** | Applications → Servers tab (role when linking asset to app), Connection Map (graph tier placement) |
| **Asset types** | Assets (properties panel → Asset type), Netbox role matches |
| **Technology families** | Technologies (Family), Administration zones page (directory services) |

---

## Tips

- **Align names with your terminology**: Review the defaults and rename values to match how your organization talks about these concepts. Records keep their link to the value; only the name changes.
- **Retire gradually**: When transitioning away from a value, tick **Stop offering** rather than removing it. This keeps historical data intact while steering users toward new options.
- **Coordinate data classes with security**: Changes to data classes should align with your information security policies. Discuss with compliance before adding or renaming classification levels.
- **Use typical ports as documentation**: The **Typical ports** field of connection types is informational. Fill it in to help users understand what ports each connection type commonly uses.
- **Tune map readability with tiers**: Keep the graph tiers of entities and server roles aligned with your architecture layers (edge, app, data) for clearer Connection Map layouts.
