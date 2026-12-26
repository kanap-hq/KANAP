# End of support

The End of support report lists what has reached, or soon reaches, the end of its support, and what each item touches: the servers that run it and the applications that rely on it. It also names the projects that deal with each deadline, and lets you attach or create one. A second view lists the missing data that keeps the report from answering.

Open it from **IT Landscape > End of support**, in the **Operations** group. You need `infrastructure:reader`. The application columns and rows appear only if you can also read applications. The projects need the right to read every project (see [Projects](#projects)).

## Deadlines

The **Deadlines** view shows one row per item whose support has ended, or ends within the horizon.

What the report watches:

| Type | What ends | Where the date comes from |
|---|---|---|
| **Technology** | A version in use on a server in service, or declared by an application in service | The version's end of standard and extended support, on the [technology](technologies.md#overview) |
| **OS** | A version of an operating system in use on a server in service | The version's end of standard and extended support, on the technology of the **Operating system** family |
| **Application** | An application in service | Its end of support date |
| **Hardware** | A physical asset in service | Its end of life or the end of its support contract, shown in the **Version** column |

Retired assets, disabled applications and versions nobody uses are left out.

**Filters**:

- **Type**: tick one or more of the four types. **All types** removes the filter.
- **Horizon**: 6, 12, 24 or 36 months. 12 months by default.
- **Project**: tick **No project**, **Ends too late**, or both. **All** removes the filter.

**Columns**: **Type**, **Item** (opens the record), **Version**, **End date**, **State**, **Project**, **Servers** and **Applications** (how many each item touches).

**State**:

- **Out of support**: every end date has passed.
- **Extended support**: standard support has ended, extended support still runs. **End date** gives the end of standard support, and the state says until when extended support runs.
- **Ends soon**: support ends within the horizon.

**What an item touches**: click a row to unfold the servers and the applications behind its counts, and its projects. Each name opens its record.

- A technology version touches the servers it is installed on, and the applications that declare it or are hosted on a server that carries it (including the virtual machines inside such a server).
- An operating system touches the servers that run that version, the applications deployed on them and on what they contain, and the applications that declare it on their **Operations** tab. Its row opens the technology.
- A piece of hardware touches its servers, what they contain, and the applications deployed on all of them. The hardware itself is not one of its servers.
- An application touches the servers it is deployed on. On a cluster, these are the cluster and its members in service.

The servers of a technology or an operating system are counted as in the **Servers** column of the [technologies list](technologies.md): the servers in service it is installed on, clusters excluded. The servers of a piece of hardware are the assets it carries, clusters excluded. The applications of a cluster still count.

### Projects

The **Project** column shows the open projects attached to each deadline: the projects that deal with it. You attach them yourself, because a project linked to a technology says neither why it is linked nor which version it concerns. A project is open until its status is **Done** or **Cancelled**: a project **On hold** still counts.

**Attach a project**: click **+** in the **Project** column, then either:

- choose an open project in the list, by its name or its reference;
- or choose **Create the project**, the last line of the list. Kadratis suggests a name, such as "End of support: PostgreSQL 14". Type another one if you prefer. The project takes your default classification, and the end date of the row as its deadline when that date is still to come. While extended support runs, the deadline is the end of extended support.

Attach as many projects as you need: for example one for the production servers and one for the others. The attachment holds for this deadline alone: another version of the same technology, or the other date of the same piece of hardware, keeps its own projects. The project also appears in the **Relations** tab of the item.

**Detach a project**: unfold the row and click the cross at the end of the project's line. The project stays linked to the item. In the same way, removing the link in the **Relations** tab does not detach the project from the deadline.

What the column says:

- **One project**: its reference and name. Click it to open the project.
- **Several projects**: their number, such as "3 projects".
- **No project**: no open project is attached. A deadline whose projects are all done or cancelled comes back here for as long as the item is still in use.
- **Ends too late**: at least one attached project has a planned end after the end of support. The deadline is met once every project is finished, so the last one to finish counts. While extended support runs, the end of extended support is the date compared. Hover over the words to read the planned ends. An item already out of support never carries this mark.

Kadratis does not know which servers each project covers. For a technology or an operating system, the **Servers** column gives the progress: it goes down as the servers leave the version.

Unfold the row to see:

- **Projects attached**: each project with its status and its planned end.
- **Other linked projects**: the open projects linked to the item without being attached to this deadline. For a technology or an operating system, the list includes those linked to the servers counted on the row, and says how many, such as "4 of 6 servers". They do not count in the **Project** column. If one of them deals with the deadline, click **Attach** on its line.

The budget is read on the project, in its [Costs](portfolio-projects.md#costs) tab.

The column, the filter and the list of projects need `portfolio_projects:reader`. A Business Contributor, who only reads the projects they take part in, does not see them. To attach or detach a project, you also need `infrastructure:member`, or `applications:member` for an application. To create one from the row, you need `portfolio_projects:member` as well.

Each change appears in the history of the item and of the project.

## Missing data

The **Missing data** view lists the records to complete so that the deadlines are right. Click a row to open the record.

| Missing data | What it means |
|---|---|
| **Hosted application without a server** | An application hosted on premises or in a private cloud has no server on a deployment in service |
| **Virtual machine without a host** | No asset contains this virtual machine |
| **On-premises technology on no server** | A technology whose hosting type is on premises (On-prem, Colocation) runs on no server |
| **Technology without a hosting type of the IT settings** | The technology's hosting type is no longer in the **Hosting types** list of the IT settings. Choose another one on the technology |
| **Database server without a database technology** | A server holds a database role for an application, yet carries no technology of the **Database** family |
| **Application with SSO without an identity technology** | An application uses SSO and has no technology of the **Directory and identity** family |
| **Technology link without a version** | A server or an application uses a technology without saying which version |
| **Version in use without an end of support date** | The report cannot tell when this version ends |

The rows about applications need the right to read applications.

## Export and print

**Export table** downloads the list on screen as a CSV or Excel file: the deadlines with the current horizon, type and project filter, or the missing data. Headers follow the language of your screen, and dates are real dates in the Excel file, which adds a **Parameters** sheet. If you see the **Project** column, the deadlines end with four more: **Project references**, **Project names**, **Latest planned end** and **Project state** (**No project**, **Ends too late** or **Project attached**). They hold the attached projects. See [Reporting](reports.md#export-options). **Print / Save as PDF** prints the report.

## Ask the assistant

[Kad](ai-assistant.md) reads both views, **Deadlines** and **Missing data**, with the same rights as the report. It names each item by its reference (`APP-4`, `AST-12`, `TEC-3`) and reads one horizon at a time: 6, 12, 24 or 36 months. Kad lists the deadlines 30 at a time and can read the following pages; its counts and totals cover every deadline. When you cannot read applications, Kad says that it left the application rows out.

Kad also reads the open projects attached to each deadline: their number, references and names, and whether there is none or one of them ends too late. It names the other linked projects apart. It can filter and count the deadlines on that. It reads the status and the planned end on the project itself. When you cannot read every project, Kad says that it does not know the projects of the deadlines.

With your approval, Kad attaches a project to a deadline or detaches it, with the same rights as on the page.

Kad can also add technology versions and correct their support dates, with your approval. The end of support of an application is a field of the application: Kad changes it as it changes the application, with the rights of the [Applications](applications.md) page.

Ask, for example: "Which applications reach their end of support in the next six months?", "End of support deadlines for the next twelve months, by type", "Which end of support deadlines in the next 24 months have no project?", "Attach PRJ-12 to the end of support of PostgreSQL 14", "Which records should I complete for the End of support report?", "PostgreSQL 16 ends its support on 31/12/2028" or "Clear the end of extended support date of version 14 of TEC-3".

## Tips

- **Clear the missing data first**: a server without its technologies, or a version without a date, never shows up in the deadlines.
- **Look 24 months ahead**: set **Horizon** to 24 months and **Project** to **No project**. The list shows the items that still need a project, in time to plan its budget. Create it from the row.
- **Use the catalog**: technologies added from the catalog come with their end of support dates. They come from endoflife.date, or from the publisher's official pages for the products Kadratis maintains (see [Versions from the catalog](technologies.md#versions-from-the-catalog)).
