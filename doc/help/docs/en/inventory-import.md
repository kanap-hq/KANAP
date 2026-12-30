# Inventory import

The inventory import brings the software of your servers, with their exact versions, into your records. Your vulnerabilities are then compared with what really runs on each server: a flaw already fixed on a server no longer counts there.

The inventory comes from a file, from GLPI or from Netbox, on one screen that works the same way for all three:

1. Kadratis reads the source and recognises what it can.
2. **Your input** asks you about the rest, in plain words.
3. **What will change** lists what is ready.
4. **Update Kadratis** writes it.

Your records change only with this button. There is one exception: the automatic update of GLPI or Netbox, once you turn it on.

## Where to find it

- Path: **IT Landscape > Inventory import**, in the **Infrastructure** group, under **Assets**
- Route: `/it/inventory`
- Permission: `infrastructure:admin`, to see the page and for everything it does. To link software to one of your applications, you also need `applications:member`. To stop or resume recording utilities, you need `settings:admin`.

An application you cannot read shows as "An application you cannot see". Someone who can see it answers that row.

## The sources

- **File**: a CSV or Excel file, exported from any inventory tool or written by hand. It gives the servers and their software.
- **GLPI**: the computers of a connected GLPI and their software, read directly. See [GLPI](#glpi) below.
- **Netbox**: the devices and virtual machines of a connected Netbox. See [Netbox](#netbox) below.

When GLPI or Netbox is connected, a choice at the top of the page switches between the sources. The page opens on the source you chose last, in the same browser. Each one has its own questions and changes, and **Update Kadratis** writes those of the source shown. The line under the title gives the date of the last reading, with the number of servers and programs.

## Load a file

1. Click **Download template** to get an empty file with the right column titles, then fill it in. You can also use the export of your own tool.
2. If the file covers your whole estate, tick **Report the servers missing from this file** first: the file is read as soon as you give it.
3. Drop the file on the page, or click **Choose a file**.

Kadratis reads the file at once, then shows its questions and what will change. If it refuses the file, nothing is loaded: the reason shows in place, with the row concerned. Correct the file and give it again.

To load another one later, click **Another file**. **Back to the list** returns to the page without loading anything.

A file holds up to 20 MB and 200,000 rows. Split a larger file into several, and leave **Report the servers missing from this file** unchecked for each of them.

### Columns

Write one row per software and server. Only the **Server** column is required. A row without software adds the server alone.

| Column | What to enter |
|--------|---------------|
| **Server** | The name of the server. |
| **Server ID** | Its identifier in your inventory tool. It recognises the server from one file to the next, even after a rename. |
| **Full name (FQDN)** | For example `srv-app-01.example.com`. It recognises the server when there is no identifier. |
| **Serial number** | The surest way to find the server among your assets. |
| **Machine type** | For example `server` or `laptop`. It sets workstations apart. Windows 10 and 11 machines are workstations, whatever this column says. |
| **Location** | Where the server is. The name of one of your locations is recognised. For another name, Kadratis asks you once which location it is. |
| **Operating system**, **System version**, **System build** | The operating system of the server, with its exact number. For Linux, the build is the running kernel, as `uname -r` gives it. |
| **Publisher**, **Software**, **Version** | What is installed, as your tool writes it. Give the full version number: it is what the vulnerabilities are compared with. A text such as `latest` or `installed` is not a version number: see [Versions without a number](#versions-without-a-number). |
| **Package format** | For a Linux package: `deb`, `rpm` or `apk`. With it, and every package of the server in the file, the [Linux packages](vulnerabilities.md#linux-packages) are examined one by one. |
| **Component** | `system`, `built_in` or `update` for a part of the operating system. Leave it empty for a program. |

The titles are accepted in English, French, German and Spanish, with or without capitals, accents and spaces. What describes the server can stand on any of its rows.

You can load the export of another tool as it is. Only its column of server names has to be titled **Server**. The columns Kadratis does not know are left out, and the page names them after the reading. When two columns have the same title, the first one is read.

### Versions without a number

A tool sometimes writes a word such as `latest` or `installed` instead of a number. Kadratis creates no version for it, and the row says so: "latest: not a version number, ignored". `n/a`, `unknown`, `none` and the like count as an empty cell, and the row shows no version.

In both cases, the version and the exact number already on the record stay. A server that did not have the software gets it with an unknown version.

When a version of your technology has a name without a digit, such as `XP`, it is recognised by that name. A server whose record already has a version number keeps that number.

### Servers missing from the file

Tick **Report the servers missing from this file** when the file covers your whole estate. For each server read before that is not in the file, Kadratis then asks you whether to retire its record. Leave the box empty for a partial file: the servers it does not mention stay as they are.

The box is about servers only. For a server that is in the file, its rows are always all its software: Kadratis asks you about what a new file no longer gives for it.

The import deletes no server, whether you tick the box or not.

## Your input { #your-input }

**Your input** holds only what Kadratis does not know. Servers come first, then software, the most vulnerable first, then the [differences](#differences). Each row is a question, with the reason it is asked and its answers as buttons. Click the name of a server or a software to see its details and the decisions already taken. A number of programs or servers opens its list.

Without an answer, the row waits. Everything else can be written, and you can answer another day. Your answers are saved as you give them and kept for the next imports and the next versions.

### Servers

Kadratis looks for each server among your assets by serial number, then full name, then name.

- **It finds one, with no contradiction**: the server is ready, under **What will change**.
- **It finds nothing alike**: the server is proposed as a new one, under **What will change** too.
- **It has a doubt**, such as another serial number, a retired record or two machines with the same name: it asks you. Answer yes, or choose **New server**, **Something else**, **Already in Kadratis…** or **Ignore**.

The software of a server that waits for an answer waits with it.

### Software

Kadratis gives each software one of the [three types](utilities.md#three-types): application, technology or utility. A product of the catalog is a technology. Agents, browsers, office and administration tools are utilities. Software with the name of one of your applications joins that application. The import creates no technology or utility with the name of one of your applications, unless you choose it.

Kadratis asks you only about the software it cannot place:

- **When it has a product to propose**, it asks you to confirm it.
- **When it does not know the name**, it asks "A utility?". **Yes, a utility** creates one.
- **Something else** opens the other proposals and a search in your technologies, utilities and applications, the catalog and the names of CVE.org. You can also create a new technology, application or utility there. To give it another name, type that name first. A new application gets a deployment in the environment of each server that has the software, and needs the `applications:member` permission.
- **Ignore**: leaves the software aside, now and at the next imports.

### Differences

When the inventory and a record disagree, that is a question like the others. What a person entered stays until you say otherwise.

| What differs | Your answers |
|--------------|--------------|
| A version, an operating system, a name, a serial number, an IP address, a rack | **Take 13.2.9** corrects the record. **Keep 13.2.1** leaves it as it is. For a long value, the buttons read **Take the inventory** and **Keep**. |
| Software the inventory no longer reads on a server, or no longer follows | **Remove** takes it off the server in Kadratis. It comes back if an import reads it again. **Keep** leaves it. |
| Software or an operating system someone removed from the record, and the inventory still reads | **Put back** or **Leave it out**. |
| A server the inventory no longer reads | **Retire the record** gives it the Retired lifecycle and deletes nothing. **Keep** leaves the record as it is. |
| The application of the software has no deployment in the environment of the server, or has several | Choose the **Deployment**, then **Confirm**. Or **Ignore**. |
| Several answers are possible, such as two exact numbers that contradict each other, or the value belongs to another source such as Netbox | **Open the record** to settle it there, or **Keep**. |

**Which deployment is this server in?** The menu lists the deployments in service of the application, then a new deployment for each environment that has none. **Other deployment…** creates one beside the others, for example a second production deployment for one company: give its environment, its name and its companies. The companies offered are those of the application. Kadratis selects the only deployment of the application, or a new one in the environment of the server. Change it if needed. When the application has exactly one deployment in that environment, Kadratis asks nothing: the line of the software shows it under **What will change**, and you can change it there. If the deployment you chose is no longer in service at the update, the question comes back. When several servers raise the same question for an application, tick **Also for the other servers in this case** to answer once.

When you take the inventory, the record changes at the next update. Until then, the row is under **Records updated**. Once you have taken a version, the next imports keep it up to date.

When you keep your record, the question comes back only if the inventory or your record says something else.

### Kad's check { #kad }

When your workspace has the assistant, Kad goes through the questions after each import. They wait until it has finished, and a line says how many are left. **See the questions without waiting** shows them at once.

What Kad settles joins **What will change** or what is left aside, with the mark "Kad" and its reason. Nothing is written before **Update Kadratis**, and you can correct any of its answers.

It chooses among the proposals of a row, or leaves aside a component whose name says what it is, such as a driver, an update or a library. It checks each choice twice. When a doubt remains, such as another publisher or a machine that may be a test one, it suggests an answer: the question stays, with the mark "Kad" and its reason. **Accept the 6 suggestions of Kad** accepts them all together. Without a suggestion, the question says what is missing. It also proposes the type of the software, with its reason.

Some decisions are always yours:

- creating a server when a record looks like it;
- a link that could merge two servers;
- a runtime such as Java, which has vulnerabilities of its own;
- what a person has already decided or taken back.

If Kad stops before the end, the page says why, and **Let Kad check** starts it again. When it has reached its limit for the day, it goes on by itself the next day. When the included messages of the month are used up, it goes on when there are messages again. With the included AI model, its checks use the [included messages](ai-models.md) of the workspace, shared with the assistant. To have it check only when you ask, turn off **Kad checks each import** in the [IT landscape settings](it-ops-settings.md#vulnerabilities). A check under way that nobody asked for then stops.

The AI model receives the publisher, name, versions and systems of a software, and its proposals. For a server, it receives the full name of the machine, domain included, its system, and the name and system of the records it may be. It never receives an address or a serial number.

## What will change

**What will change** holds everything the next update writes. Correct a row if needed:

- **New servers**: each one has a type, an environment and a location, proposed from the inventory, your last choices and your other servers. A location you create here is written with the rest, when you click **Update Kadratis**. Change them on the row, or for every new server on the line **For all of them**. **Change** links the server to a record you already have. **Ignore** leaves it aside, with its software.
- **Servers already in Kadratis**: the record each server was recognised as, and why.
- **Records updated**: a new operating system or exact number on a server you already have, the differences where you took the inventory, and the technologies and utilities to complete.
- **Applications**, **Technologies** and **Utilities**: what each software becomes, with the servers it is on. See [The type of each software](#utilities). A new application also shows the environments of its deployments. An application you already have shows the deployment its new servers go to: click it to choose another one. **Other deployment…** also lets you choose which of these servers go there.

A technology or a utility typed by hand without an identifier is completed at the next update, when Kadratis is certain of the product: the same name, and no other publisher. The row says, for example, "To complete: publisher Grafana Labs, identifiers of Grafana". Its name stays, and the identifiers you removed do not come back. The automatic update of GLPI does not complete these records.

**Change** corrects what Kadratis or Kad found. **Undo** cancels your own answer.

When you change or ignore software already written on your servers, its links stay. Kadratis then asks you whether to remove them.

### The type of each software { #utilities }

Software that the update creates has a menu for its type: **New application**, **New technology** or **New utility**. Kadratis proposes one. Change it before you update, and the import keeps your choice.

Software that joins one of your applications becomes its [tracked software](applications.md#tracked-software). The update links the server to the application and records the version. You need the `applications:member` permission.

After **Remove** on the tracked software of an application, the import goes on with its deployments, and tracks no software for it until someone chooses one. After a change of software, the next import records the versions on the new one.

If you do not want to record utilities, click **Stop recording utilities** in the **Utilities** group. You need the right to administer the IT settings (`settings:admin`), and the button shows when vulnerabilities are followed. New utilities are then left aside, under **Utilities, which you do not record**. The ones you already have stay up to date. **Take back** records a single one, and **Record utilities again** brings them all back.

After the update, **See the utilities** opens their list. See [Utilities](utilities.md).

### What is left aside

**See what is left aside (128)**, at the bottom of the page, shows what will not be written, grouped by reason. Kadratis leaves aside by itself the components of the system, the applications shipped with it, updates, libraries, the everyday packages of Linux distributions and workstations. The only workstations it reads are those that already have a record in your assets.

**Workstations**: a machine that runs Windows 10 or 11 is a workstation. The line under the title counts them, for example "3 Windows 11 workstations left aside", with **Take back**. Use it when some of these machines act as servers: they are then read like the others. When there are more than 200, their software comes with the next reading.

What is left aside stays there in later imports, whatever its version, until you click **Take back**. On a row Kadratis left aside itself, you then choose what it is. A component Kad left aside is looked at again when an import finds a product it could be.

The records you kept as they are appear here too. **Take back** asks the question again.

## Update Kadratis

**Update Kadratis (42)** gives the number of rows ready. One click writes them all. A line then says what was done and how many questions are waiting, and **See the details** opens the **Import report**. When there is nothing to write, the button is absent.

If the inventory changed in the meantime, nothing is written. The page shows the new list: check it, then click again.

You can update as often as you like. Afterwards, the [Vulnerabilities](vulnerabilities.md) page compares the exact version of each server. A Linux server that lists all its packages is compared with the advisories of its distribution: see [Linux packages](vulnerabilities.md#linux-packages).

What an inventory brings for the first time sends no email. A vulnerability published later is announced as usual.

### Exact numbers

When a person left an exact number empty, the update fills it, and the next ones keep it up to date. It never overwrites a number a person entered.

For example, you entered Grafana 13.2 on a server, without its exact number, and the inventory reads 13.2.9. The row says "Exact number to fill: 13.2.9".

- Only the number is written. The version, the note and the author of the link stay, and the history of the server says which import filled the number.
- As soon as you change or empty the number, it is yours. An import no longer writes it, and Kadratis asks you when it reads another one.
- When two fields or two inventories give more or less of the same number, the most precise one is kept. A less precise reading later does not remove it. This matters for Windows, whose last part is the patch level: `10.0.20348.2402` stays when a reading says only `10.0.20348`.
- When a Windows server is read with two patch levels that contradict each other, such as `10.0.20348.2402` and `10.0.20348.2966`, Kadratis takes neither and asks you to enter the right one on the record. If you have already entered one of the two, it asks nothing.
- When you take back the software or the server, a number filled by an import is emptied again. One you entered stays.
- The automatic update of GLPI waits until you have updated once yourself on a link you entered. After that, it keeps the number up to date by itself.

### Refused rows

A record can refuse a change, for example because its location was deleted or its name is already used. The rest is written all the same. The report names each refused row with the reason, and the row becomes a question again. A refused operating system is tried again at the next update.

### History

The **History** button, at the top right of the page for a file and GLPI, shows the files loaded, the readings of GLPI and the changes applied, with the date and the person. **Show details** opens the whole report.

## The next import

Give a new file, or read GLPI again, whenever you want fresh versions. Only what is new asks for your attention:

- An updated operating system or software you already have goes straight to **What will change**.
- Software that is gone, or a version that differs from the one a person entered, is a question.
- A technology you removed from a server comes back only if you answer **Put back**.
- What you left aside stays aside.

## GLPI

The **GLPI** view reads the inventory your GLPI agents already send. Nothing is written in GLPI.

### Turn it on

1. In **Administration > Integrations**, connect GLPI: its address and a user token. It is the same connection as the one used for tickets, and the inventory is read even when the ticket import is off.
2. Turn on **Read the software inventory**, then save.
3. In the inventory import, open the **GLPI** view and click **Read now**. The line under the title gives the date of the reading and what it found.

In Kadratis, the GLPI card needs the permission `ai_settings:admin`, and its two inventory switches need `infrastructure:admin`.

In GLPI, the account needs the right to read computers and software, on every entity. When it does not see every computer, the page says so, and the servers it cannot see are not reported as gone.

### Locations

GLPI gives a location for each computer, for example `France > Lyon > Room 2`. Kadratis looks for one of your locations with the same name, starting with the most precise: `Room 2`, then `Lyon`, then `France`.

- **The name is found**: the new server gets this location.
- **The name is not found**: Kadratis asks you once, whatever the number of servers there. Choose a location, or create one: it is written with the rest when you click **Update Kadratis**. A tick box gives the same answer to the other places next to it, such as every room of one building.
- **GLPI gives no location**: the new server gets the usual proposal, with the note **No location in GLPI**.

For a server that already has a record, another location is a difference: both values are shown, and nothing changes without your answer. A tick box gives the same answer to every server in the same case.

Your answers are kept in **IT landscape → Settings**, on the **GLPI** tab, beside **Netbox**. The **Mappings** button of the **GLPI** view opens it. The table lists the places of GLPI, the number of servers and the location of each one. Change a row there at any time: the new servers follow at once, and the records that already exist become differences in the import. Before the first reading, the tab offers **Read now**.

In GLPI, the account needs the right to read the locations. Without it, servers are read without a location.

### Automatic update

Turn on **Update automatically** to have GLPI read every 6 hours. It starts after a first reading made by a person. It keeps the servers already written up to date: their operating system, and the software already written on at least one server. When it finds an application on one more of these servers, it puts that server in the only deployment of its environment, or in the one you chose here. New servers, new software and differences wait for you on the page, and so does an operating system that is not among your technologies yet.

### When GLPI changes

- **A computer added again.** GLPI gives it a new number. Kadratis recognises it by its serial number, or by its name when it has none, and keeps its record. The details of the server show the change under **Decisions**.
- **Another GLPI address.** Read it once yourself. Servers are recognised the same way. The others are read as new servers, and Kadratis asks you about those the new address does not have. Nothing is written automatically until you check the servers and confirm them here once, with **Update Kadratis**, or with **Confirm these servers** when there is nothing to write.
- **A reading that fails.** Your records stay as they are. One reading takes at most 20 minutes, 200 MB, and 300,000 rows per table of GLPI (the workstations and their software count too).

### GLPI and Netbox together

Each one gives what it knows best:

| Information | Netbox and GLPI both know the server | GLPI alone knows it |
|-------------|--------------------------------------|---------------------|
| Name, type, location, rack, serial number, IP address | Netbox | GLPI fills what is empty (host name, serial number, IP address, rack). Another location is a difference. |
| Operating system and its version | GLPI | GLPI |
| Software | GLPI | GLPI |
| What a person entered | Kept (the update fills an empty exact number) | Kept (the update fills an empty exact number) |

- A server Netbox does not have shows **Netbox does not know it.**
- When a server disappears from one of the two, Kadratis asks you about it. You can retire its record once the other no longer sees it either.
- When GLPI is disconnected, when its inventory is turned off, or when it has not been read successfully for seven days, Netbox gives the operating system again at its next synchronisation.

## Netbox

The **Netbox** view holds the devices and virtual machines of your Netbox. It works the same way, with a few differences:

- **Read Netbox again** refreshes the page. **Mappings** opens the settings that say which roles and sites are imported.
- **Ignore** and **Keep** are saved at once: they change no asset. Linking, creating and retiring wait for **Update Kadratis**, in the open browser tab. Closing the tab loses them.
- A large inventory is handled in parts of 500 objects. The next part appears after the update.
- When the automatic synchronisation is on, the hourly run writes what raises no question. The rest waits for you here.

The matching rules and the fields Netbox fills in are on [Netbox synchronisation](netbox.md).
