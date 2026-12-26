# Inventory import

The inventory import brings the software of your servers, with their exact versions, into your records. Your vulnerabilities are then compared with what really runs on each server: a flaw already fixed on a server no longer counts there.

You load what an inventory saw. Kadratis recognises most of the software by itself and asks you about the rest. Each question comes once: your answer is kept for the next imports and the next versions.

Nothing you do on this page changes your servers, technologies or applications before you press **Apply**. The one exception is **Retire now**, on a Netbox object.

## Where to find it

- Path: **IT Landscape > Inventory import**, in the **Infrastructure** group, under **Assets**
- Route: `/it/inventory`
- Permission: `infrastructure:admin`, to see the page and for everything it does. To link software to one of your applications, you also need `applications:member`.

An application you cannot read shows as "An application you cannot see". Someone who can see it handles that row.

## The sources

- **File**: a CSV or Excel file, exported from any inventory tool or written by hand. It gives the servers and their software.
- **Netbox**: the devices and virtual machines of a connected Netbox. See [Netbox](#netbox) below.

When Netbox is connected, a choice at the top of the page switches between **Servers and software** and **Netbox**. The line under the title gives the date of the last reading, with the number of servers and installations.

## Load a file

1. Click **Load a file**.
2. Click **Download template** to get an empty file with the right column titles, then fill it in.
3. Drop your file in the window. **Preflight check** reads it and says what it finds, without loading anything.
4. Load it. The lists of the page fill up.

A file holds up to 20 MB and 200,000 rows. When one row has an error, nothing is loaded and the window names the row.

### Columns

Write one row per software and server. Only the **Server** column is required. A row without software adds the server alone.

| Column | What to enter |
|--------|---------------|
| **Server** | The name of the server. |
| **Server ID** | Its identifier in your inventory tool. It recognises the server from one file to the next, even after a rename. |
| **Full name (FQDN)** | For example `srv-app-01.example.com`. It recognises the server when there is no identifier. |
| **Serial number** | The surest way to find the server among your assets. |
| **Machine type** | For example `server` or `laptop`. It sets workstations apart. |
| **Operating system**, **System version**, **System build** | The operating system of the server, with its exact number. |
| **Publisher**, **Software**, **Version** | What is installed, as your tool writes it. Give the full version number: it is what the vulnerabilities are compared with. |
| **Package format** | For a Linux package: `deb`, `rpm` or `apk`. |
| **Component** | `system`, `built_in` or `update` for a part of the operating system. Leave it empty for a program. |

The titles are accepted in English, French, German and Spanish. What describes the server can stand on any of its rows.

### The file lists every server

Tick **The file lists every server** when the file covers your whole estate. The servers it leaves out are then shown as missing. Leave the box empty for a partial file: the servers it does not mention stay as they are.

In both cases, the rows of a server are all its software. What a new file no longer gives for that server is reported under **Differences**.

## The lists

### To decide

**To decide** holds what Kadratis is unsure about. Servers come first, then software, the most vulnerable first. Each row shows what the source saw, a proposal and the reason for the question, for example "Same name, another publisher." or "No record has this name."

Click the name of a row to see its servers, its versions and the decisions already taken.

### Ready

**Ready** holds what the next **Apply** will write: what Kadratis recognised with certainty, and what you accepted. You can still change any of it.

### Waiting for a server

Under **Ready**, **Servers to update** lists the servers that already have their record and whose operating system changed since, even by its exact number alone. Each row says what the record has and what **Apply** will write.

**Waiting for a server** lists the software Kadratis recognised on servers you have not decided yet. **Apply** writes nothing for it, and does not count it. A link takes you to the servers to decide.

### Set aside

**Set aside** holds what will not be written, grouped by reason. Click a group to open it. Kadratis sets aside by itself the components of the system, the applications shipped with it, updates, libraries, the everyday packages of Linux distributions and workstations.

### Differences

**Differences** appears when the inventory and your records disagree. **Apply** changes none of it. Open the server or the technology from the row, and correct the record if the inventory is right.

| Difference | What it means |
|------------|---------------|
| **Another version** | A link entered by a person, or by another source, names another version. |
| **Another operating system** | The record of the server names another operating system. |
| **No longer read** | The inventory had written this link, and no longer sees the software on the server. The date says since when. |
| **Link deleted by a person** | Someone removed the technology from the server, and the inventory still sees it. |
| **Operating system deleted by a person** | The same, for the operating system. |
| **Server no longer read** | A file that lists every server no longer mentions this one. |
| **No deployment for this server** | The software is one of your applications, and it has no deployment in the environment of the server. |
| **Several deployments possible** | The application has several deployments in that environment. Choose one on the application. |

## Decide

| Gesture | Key | What it does |
|---------|-----|--------------|
| **Accept** | `A` | Takes the proposal shown. |
| **Choose something else** | `C` | Opens the other proposals and a search in your technologies, your applications, the catalog and the names of CVE.org. You can also create a new technology. |
| **Set aside** | `E` | Leaves the row out, now and at the next imports. |
| **Undo** | `Z` | Puts back the last decision, then the one before it. |
| **Take back** | | Cancels a decision under **Ready** or **Set aside**. The row goes back to what Kadratis had found. On a row Kadratis set aside itself, you choose what it is. |

The up and down arrows move from row to row. Tick several rows to accept them, set them aside or link them to one technology together.

Your decisions are saved as you take them. You can leave the page and come back later. **Undo** works until you apply, load a file or leave the page. After that, use **Take back**.

### Kad's check { #kad }

When your workspace has the assistant, Kad goes through **To decide** after each import. You can keep working meanwhile: the page says how many rows are left. What he settles goes to **Ready** or **Set aside**, marked "Kad" with his reason. Nothing is written on a record before **Apply**, and **Take back** undoes any of his decisions.

Kad chooses among the proposals of a row, or sets aside a component whose name says what it is, such as a driver, an update or a library. He checks each choice twice. When he cannot settle a row, he leaves it to you and says what is missing. Some decisions are always yours:

- creating a server;
- a link that could merge two servers;
- a runtime such as Java, which has vulnerabilities of its own;
- what a person has already decided or taken back.

A component Kad set aside is looked at again when an import finds a product it could be.

Under **Ready**, tick **Kad's decisions only** to review his choices.

If Kad stops before the end, the page says why, and **Let Kad check** starts him again. When he has reached his limit for the day, he goes on by himself the next day; when the included messages of the month are used up, he goes on when there are messages again. With the included AI model, his checks use the [included messages](ai-models.md) of the workspace, shared with the assistant. To have him check only when you ask, turn off **Kad checks each import** in the [IT landscape settings](it-ops-settings.md#vulnerabilities). A check under way that nobody asked for then stops.

The AI model receives the publisher, name, versions and systems of a software, and its proposals. For a server, it receives the full name of the machine, domain included, its system, and the name and system of the records it may be. It never receives an address or a serial number.

### Servers

Kadratis looks for each server among your assets by serial number, then full name, then name. When it finds one with no contradiction, the server is ready. When there is a doubt, such as another serial number or a retired record, it asks you.

A server is created only if you ask for it. Accept a server that has no record, then give its type, environment and location. When you accept several, the answer applies to all of them.

### Workstations

Workstations are not imported. The only ones read are those that already have a record in your assets. The others are under **Set aside**, in the **Workstations** group.

## The vulnerabilities column

The **Vulnerabilities** column helps you start with what matters. It counts the vulnerabilities published for the product, whatever the version, and says how many are known to be exploited. After **Apply**, the [Vulnerabilities](vulnerabilities.md) page compares the exact version of each server and keeps those that concern it.

- **To confirm**: the software is a package of a Linux distribution. The distribution adds fixes to its packages without changing the publisher's number, so the version alone does not settle the question.
- **Not counted**: there is no product to count them for yet.

The column shows when your workspace follows the CVE.org list.

What an inventory brings for the first time sends no email. A vulnerability published later is announced as usual.

## Apply

1. Click **Apply**. The **What will change** window lists the servers, technologies, versions and links to write, with their names. Nothing is written yet.
2. Click **Apply** in the window to write them.
3. The **Import report** says what was written.

If the inventory changed while you were reading, nothing is written: the window shows the new list and you confirm again.

What still waits for a decision is left for the next time. You can apply as often as you like.

### Refused rows

A record can refuse a change, for example because its location was deleted or its name is already used. The rest is written all the same. The report names each refused row with the reason, and the row goes back to **To decide**. A refused operating system is tried again at the next **Apply**.

### Reports

**Reports** keeps the history of the files loaded and the changes applied, with the date and the person.

## The next import

Load a new file whenever you want fresh versions. Only what is new asks for your attention.

- **Updated operating system**: the server shows under **Servers to update** in **Ready**, and **Apply** writes the new version.
- **Updated software**: it goes to **Ready**, and **Apply** writes the new version on the server.
- **Software that is gone**: the link stays on the record and shows under **Differences**. You decide whether to remove it.
- **Links entered by a person**: an import never changes them. If the version differs, it shows under **Differences**.
- **Technologies you removed from a server**: they do not come back on that server.
- **What you set aside**: it stays aside.

## Netbox

The **Netbox** view holds the devices and virtual machines of your Netbox. It works the same way, with a few differences:

- **Linked** replaces **Differences**: it lists the objects already tied to an asset.
- **Read Netbox again** refreshes the lists. **Mappings** opens the settings that say which roles and sites are imported.
- Your decisions are kept in the open browser tab until you apply. Closing the tab loses them.
- **Retire now** marks as retired an asset that is no longer in Netbox. It asks you to confirm, then writes at once, without waiting for **Apply**.
- When the automatic synchronisation is on, the hourly run applies what raises no question. What needs a decision waits for you here.

The matching rules and the fields Netbox fills in are on [Netbox synchronisation](netbox.md).
