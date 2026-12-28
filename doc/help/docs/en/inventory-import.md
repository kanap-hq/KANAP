# Inventory import

The inventory import brings the software of your servers, with their exact versions, into your records. Your vulnerabilities are then compared with what really runs on each server: a flaw already fixed on a server no longer counts there.

The inventory comes from a file, from GLPI or from Netbox. Kadratis recognises most of the software by itself and asks you about the rest. Each question comes once: your answer is kept for the next imports and the next versions.

Nothing you do on this page changes your servers, technologies or applications before you press **Apply**. There are three exceptions: **Update**, under **Differences**, which shows you what will change first, **Retire now**, on a Netbox object, and the automatic update of GLPI or Netbox, once you turn it on.

## Where to find it

- Path: **IT Landscape > Inventory import**, in the **Infrastructure** group, under **Assets**
- Route: `/it/inventory`
- Permission: `infrastructure:admin`, to see the page and for everything it does. To link software to one of your applications, you also need `applications:member`.

An application you cannot read shows as "An application you cannot see". Someone who can see it handles that row.

## The sources

- **File**: a CSV or Excel file, exported from any inventory tool or written by hand. It gives the servers and their software.
- **GLPI**: the computers of a connected GLPI and their software, read directly. See [GLPI](#glpi) below.
- **Netbox**: the devices and virtual machines of a connected Netbox. See [Netbox](#netbox) below.

When GLPI or Netbox is connected, a choice at the top of the page switches between the sources. Each view has its own lists, and **Apply** writes what the view shows. The line under the title gives the date of the last reading, with the number of servers and installations.

## Load a file

1. Click **Load a file**.
2. Click **Download template** to get an empty file with the right column titles, then fill it in.
3. Drop your file in the window. **Preflight check** reads it and says what it finds, without loading anything.
4. Load it. The lists of the page fill up.

A file holds up to 20 MB and 200,000 rows. When one row has an error, nothing is loaded and the window names the row. Split a larger file into several, and leave **The file lists every server** unchecked for each of them.

### Columns

Write one row per software and server. Only the **Server** column is required. A row without software adds the server alone.

| Column | What to enter |
|--------|---------------|
| **Server** | The name of the server. |
| **Server ID** | Its identifier in your inventory tool. It recognises the server from one file to the next, even after a rename. |
| **Full name (FQDN)** | For example `srv-app-01.example.com`. It recognises the server when there is no identifier. |
| **Serial number** | The surest way to find the server among your assets. |
| **Machine type** | For example `server` or `laptop`. It sets workstations apart. |
| **Operating system**, **System version**, **System build** | The operating system of the server, with its exact number. For Linux, the build is the running kernel, as `uname -r` gives it. |
| **Publisher**, **Software**, **Version** | What is installed, as your tool writes it. Give the full version number: it is what the vulnerabilities are compared with. A text such as `latest` or `installed` is not a version number: see [Versions without a number](#versions-without-a-number). |
| **Package format** | For a Linux package: `deb`, `rpm` or `apk`. With it, and every package of the server in the file, the [Linux packages](vulnerabilities.md#linux-packages) are examined one by one. |
| **Component** | `system`, `built_in` or `update` for a part of the operating system. Leave it empty for a program. |

The titles are accepted in English, French, German and Spanish, with or without capitals, accents and spaces. What describes the server can stand on any of its rows.

You can load the export of another tool as it is. Only its column of server names has to be titled **Server**. The columns Kadratis does not know are left out, and the check names them. When two columns have the same title, the first one is read.

### Versions without a number

A tool sometimes writes a word such as `latest` or `installed` instead of a number. Kadratis creates no version for it, and the row says so before **Apply**: "latest: not a version number, ignored". `n/a`, `unknown`, `none` and the like count as an empty cell, and the row shows no version.

In both cases, the version and the exact number already on the record stay. A server that did not have the software gets it with an unknown version.

When a version of your technology has a name without a digit, such as `XP`, it is recognised by that name. A server whose record already has a version number keeps that number.

### Servers missing from the file

Tick **Report the servers missing from this file** when the file covers your whole estate. A server read before that is not in the file then shows under **Differences**, as **Server no longer read**. Leave the box empty for a partial file: the servers it does not mention stay as they are.

The import deletes nothing, whether you tick the box or not. A server that is gone keeps its record until you change it yourself.

The box is about servers only. For a server that is in the file, its rows are always all its software: what a new file no longer gives for it is reported under **Differences**.

## The lists

### To decide

**To decide** holds what Kadratis is unsure about. Servers come first, then software, the most vulnerable first. Each row shows what the source saw, a proposal and the reason for the question, for example "Same name, another publisher." or "No record has this name."

Click the name of a row to see its servers, its versions and the decisions already taken.

### Ready

**Ready** holds what the next **Apply** will write: what Kadratis recognised with certainty, and what you accepted. You can still change any of it.

### Servers to update

Under **Ready**, **Servers to update** lists the servers that already have a record and whose operating system is new or has changed, even if only its exact number did. Each row says what the record has and what **Apply** will write. An operating system entered by a person stays as it is: if it differs, it shows under **Differences**.

### Waiting for a server

Under **Ready**, **Waiting for a server** lists the software Kadratis recognised on servers you have not decided yet. The number on the **Ready** tab includes it. **Apply** writes nothing for it, and its own number leaves it out. A link takes you to the servers to decide.

### Set aside

**Set aside** holds what will not be written, grouped by reason. Click a group to open it. Kadratis sets aside by itself the components of the system, the applications shipped with it, updates, libraries, the everyday packages of Linux distributions and workstations.

What is set aside stays set aside in later imports, whatever its version, until you take it back. A component Kad set aside is the exception: see [Kad's check](#kad).

### Differences

**Differences** appears when the inventory and your records disagree. **Apply** changes none of it: what a person entered stays until you say otherwise.

When the inventory is right, click **Update** on the row, or tick several rows and click **Update** above the list. The **What will change** window shows what will be written. Click **Update** in the window to confirm.

What **Update** does depends on the difference:

- **Another version**: the server takes the version of the inventory. The next imports then keep it up to date.
- **Another operating system**, **Another name**, **Another serial number**, **Another IP address**, **Another rack**: the record takes the value of the inventory.
- **No longer read**, **No longer updated**: the software is removed from the server in Kadratis. It comes back if an import reads it again.
- **Link deleted by a person**, **Operating system deleted by a person**: it is put back.
- **No deployment for this server**: the deployment is created, and the server is linked to it.

A row without **Update** is settled on the record itself: open the server, the technology or the application from the row. This is the case when several answers are possible, when a server is no longer read, and for the fields Netbox fills in.

The list is read again at each import and each time a record changes. It keeps no past difference: a row leaves the list by itself once the record and the inventory agree, and a difference you leave as it is stays there, with its date.

An exact number left empty on the record is under **Ready**: see [Exact numbers](#exact-numbers).

| Difference | What it means |
|------------|---------------|
| **Another version** | A link entered by a person, or by another source, names another version, or has another exact number. |
| **Several exact numbers read** | A link has the right version without its exact number, and the inventory reads several for it on the same server. The row gives them, and none is written: enter the right one on the server. |
| **Another operating system** | The record of the server names another operating system, or a person entered another exact number for it. |
| **No longer read** | The inventory had written this link, and no longer sees the software, or that version of it, on the server. The date says since when the software is gone. |
| **No longer updated** | The inventory had written this link, then someone took the software or the server back, set it aside or chose something else. The link stays on the record as it was, and imports no longer change it. |
| **Link deleted by a person** | Someone removed the technology from the server, and the inventory still sees it. |
| **Operating system deleted by a person** | The same, for the operating system. |
| **Server no longer read** | GLPI, or a file loaded with **Report the servers missing from this file**, no longer mentions this one. **Still in Netbox** means that Netbox still has it. |
| **Netbox gives another operating system** | GLPI and Netbox disagree. The operating system read by GLPI is kept. |
| **Another name**, **Another serial number**, **Another IP address**, **Another rack** | GLPI gives another value than the record. The page of the server shows both values too. |
| **No deployment for this server** | The software is one of your applications, and it has no deployment in the environment of the server. |
| **Several deployments possible** | The application has several deployments in that environment. Choose one on the application. |

## Decide

| Gesture | Key | What it does |
|---------|-----|--------------|
| **Accept** | `A` | Takes the proposal shown. |
| **Choose something else** | `C` | Opens the other proposals and a search in your technologies, your applications, the catalog and the names of CVE.org. You can also create a new technology or a [new application](#new-application). |
| **Set aside** | `E` | Leaves the row out, now and at the next imports. |
| **Undo** | `Z` | Puts back the last decision, then the one before it. |
| **Take back** | | Cancels a decision under **Ready** or **Set aside**. The row goes back to what Kadratis had found. On a row Kadratis set aside itself, you choose what it is. |

The up and down arrows move from row to row. Tick several rows to accept them, set them aside or link them to one technology together.

Taking back, setting aside or changing a row already applied removes no link from your records. The links it had written stay as they are, the message says how many, and they show under **Differences** as **No longer updated**. Choose the same technology again, and the next **Apply** updates them as before. Only an exact number an import had filled on a link entered by a person is emptied again.

Your decisions are saved as you take them. You can leave the page and come back later. **Undo** works until you apply, load a file or leave the page. After that, use **Take back**.

### New application { #new-application }

Some software is one of your applications: a program written for you, or a service with its own owners. When it has no record yet, choose **New application** in the window that opens with **Choose** or **Choose something else**.

To give it another name than the software, type the name in the search first. The row goes to **Ready**, like your other decisions. **Apply** then creates the application, with a deployment in the environment of each server that has the software, and links the servers to it. You need the `applications:member` permission.

**New technology** is for software you follow by its versions and vulnerabilities. It is created by **Apply** too.

### Kad's check { #kad }

When your workspace has the assistant, Kad goes through **To decide** after each import. You can keep working meanwhile: a banner above the lists says how many rows are left, then what Kad did once he has finished. What it settles goes to **Ready** or **Set aside**, marked "Kad" with its reason. Nothing is written on a record before **Apply**, and **Take back** undoes any of its decisions.

Kad chooses among the proposals of a row, or sets aside a component whose name says what it is, such as a driver, an update or a library. It checks each choice twice. When it cannot settle a row, it leaves it to you and says what is missing.

When it has an answer but a doubt remains, such as another publisher or a machine that may be a test one, it suggests it. The row stays under **To decide**, with its suggestion first and a reason that starts with "Suggested, to confirm". **Accept** takes the suggestion, as your decision. When it suggests to set a software aside, the proposal reads **Set aside**, and **Accept** sets it aside. Tick **Kad's suggestions only** to see them together, then select those you agree with and accept them in one go. A suggestion goes away when a later import changes what the row may be.

Some decisions are always yours:

- creating a server;
- a link that could merge two servers;
- a runtime such as Java, which has vulnerabilities of its own;
- what a person has already decided or taken back.

A component Kad set aside is looked at again when an import finds a product it could be.

Under **Ready**, tick **Kad's decisions only** to review its choices.

If Kad stops before the end, the page says why, and **Let Kad check** starts it again. When it has reached its limit for the day, it goes on by itself the next day; when the included messages of the month are used up, it goes on when there are messages again. With the included AI model, its checks use the [included messages](ai-models.md) of the workspace, shared with the assistant. To have it check only when you ask, turn off **Kad checks each import** in the [IT landscape settings](it-ops-settings.md#vulnerabilities). A check under way that nobody asked for then stops.

The AI model receives the publisher, name, versions and systems of a software, and its proposals. For a server, it receives the full name of the machine, domain included, its system, and the name and system of the records it may be. It never receives an address or a serial number.

### Servers

Kadratis looks for each server among your assets by serial number, then full name, then name. When it finds one with no contradiction, the server is ready. When there is a doubt, such as another serial number or a retired record, it asks you.

A server is created only if you ask for it. Accept a server that has no record, then give its type, environment and location. When you accept several, the answer applies to all of them.

### Workstations

Workstations are not imported. The only ones read are those that already have a record in your assets. The others are under **Set aside**, in the **Workstations** group.

## The vulnerabilities column

The **Vulnerabilities** column helps you start with what matters. It counts the vulnerabilities published for the product, whatever the version, and says how many are known to be exploited. After **Apply**, the [Vulnerabilities](vulnerabilities.md) page compares the exact version of each server and keeps those that concern it.

- **To confirm**: the software is a package of a Linux distribution. The distribution adds fixes to its packages without changing the publisher's number, so the version alone does not settle the question. After **Apply**, a server that lists all its packages is compared with the distribution's own advisories: see [Linux packages](vulnerabilities.md#linux-packages).
- **Not counted**: there is no product to count them for yet.

The column shows when your workspace follows the CVE.org list.

What an inventory brings for the first time sends no email. A vulnerability published later is announced as usual.

## Apply

1. Click **Apply**. The **What will change** window lists the servers, technologies, versions, links and operating systems to write, with their names. Each line shows the first names, up to a hundred on request, and the total. Nothing is written yet.
2. Click **Apply** in the window to write them.
3. The **Import report** says what was written.

If the inventory changed while you were reading, nothing is written: the window shows the new list and you confirm again.

What still waits for a decision is left for the next time. You can apply as often as you like.

### Exact numbers

When a person left an exact number empty, an import fills it once you press **Apply**, and keeps it up to date at the next imports. It never overwrites a number a person entered.

For example, you entered Grafana 13.2 on a server, without its exact number, and the inventory reads 13.2.9. The row is under **Ready** and says "Exact number to fill: 13.2.9". For an operating system, it is in **Servers to update**. You can set it aside like any other row.

- **Apply** writes the number and nothing else. The version, the note and the author of the link stay, and the history of the server says which import filled the number.
- The next imports keep the number up to date, through **Ready** and **Apply**. They never remove the link, and never change its version.
- As soon as you change or empty the number, it is yours. An import no longer writes it, and another number read shows under **Differences**.
- When you take back the software or the server, a number filled by an import is emptied again. One you entered stays.
- The automatic update of GLPI waits for your first **Apply** on a link you entered. After that, it keeps the number up to date by itself.

### Refused rows

A record can refuse a change, for example because its location was deleted or its name is already used. The rest is written all the same. The report names each refused row with the reason, and the row goes back to **To decide**. A refused operating system is tried again at the next **Apply**.

### History

The **History** button, at the top right of the page, shows the files loaded, the readings of GLPI and the changes applied, with the date and the person. Each entry says what changed, for example the links created or updated, or that nothing did. **Show details** opens the whole report.

## The next import

Load a new file, or read GLPI again, whenever you want fresh versions. Only what is new asks for your attention.

- **Updated operating system**: the server shows under **Ready**, in **Servers to update**, and **Apply** writes the new version.
- **Updated software**: it goes to **Ready**, and **Apply** writes the new version on the server.
- **Software that is gone**: the link stays on the record and shows under **Differences**. **Update** removes it.
- **Links entered by a person**: an import only fills their [exact number](#exact-numbers) when it is empty, once you apply it. If the version differs, it shows under **Differences**, where **Update** takes the version of the inventory.
- **Technologies you removed from a server**: they do not come back on that server, unless you click **Update** under **Differences**.
- **What you set aside**: it stays aside.

## GLPI

The **GLPI** view reads the inventory your GLPI agents already send. Nothing is written in GLPI.

### Turn it on

1. In **Administration > Integrations**, connect GLPI: its address and a user token. It is the same connection as the one used for tickets, and the inventory is read even when the ticket import is off.
2. Turn on **Read the software inventory**, then save.
3. In the inventory import, open the **GLPI** view and click **Read now**. The line under the title gives the date of the reading and what it found.

In Kadratis, the GLPI card needs the permission `ai_settings:admin`, and its two inventory switches need `infrastructure:admin`.

In GLPI, the account needs the right to read computers and software, on every entity. When it does not see every computer, the page says so, and the servers it cannot see are not reported as gone.

### Automatic update

Turn on **Update automatically** to have GLPI read every 6 hours. It starts after a first reading made by a person. It keeps the servers you have already applied up to date: their operating system, and the software you have already applied on at least one server. New servers and new software wait for you in the lists, and so does an operating system that is not among your technologies yet.

### When GLPI changes

- **A computer added again.** GLPI gives it a new number. Kadratis recognises it by its serial number, or by its name when it has none, and keeps its record. The details of the server show the change under **Decisions**.
- **Another GLPI address.** Read it once yourself. Servers are recognised the same way. The others are read as new servers, and those the new address does not have show under **Differences**. The automatic update waits until you check the servers and press **Apply**.
- **A reading that fails.** Your records stay as they are. One reading takes at most 20 minutes, 200 MB, and 300,000 rows per table of GLPI (the workstations and their software count too).

### GLPI and Netbox together

Each one gives what it knows best:

| Information | Netbox and GLPI both know the server | GLPI alone knows it |
|-------------|--------------------------------------|---------------------|
| Name, type, location, rack, serial number, IP address | Netbox | GLPI fills what is empty (host name, serial number, IP address, rack) |
| Operating system and its version | GLPI | GLPI |
| Software | GLPI | GLPI |
| What a person entered | Kept (GLPI fills an empty exact number, on **Apply**) | Kept (GLPI fills an empty exact number, on **Apply**) |

- A server Netbox does not have shows **Netbox does not know it.**
- When a server disappears from one of the two, it is reported. You can retire it once the other no longer sees it either.
- When GLPI is disconnected, when its inventory is turned off, or when it has not been read successfully for seven days, Netbox gives the operating system again at its next synchronisation.

## Netbox

The **Netbox** view holds the devices and virtual machines of your Netbox. It works the same way, with a few differences:

- **Linked** replaces **Differences**: it lists the objects already tied to an asset.
- **Read Netbox again** refreshes the lists. **Mappings** opens the settings that say which roles and sites are imported.
- Your decisions are kept in the open browser tab until you apply. Closing the tab loses them.
- **Retire now** marks as retired an asset that is no longer in Netbox. It asks you to confirm, then writes at once, without waiting for **Apply**.
- When the automatic synchronisation is on, the hourly run applies what raises no question. What needs a decision waits for you here.

The matching rules and the fields Netbox fills in are on [Netbox synchronisation](netbox.md).
