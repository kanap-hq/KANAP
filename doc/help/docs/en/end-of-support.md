# End of support

The End of support report lists what has reached, or soon reaches, the end of its support, and what each item touches: the servers that run it and the applications that rely on it. It also names the projects, requests and tasks that deal with each deadline, and lets you attach or create one. A second view lists the missing data that keeps the report from answering.

Open it from **IT Landscape > End of support**, in the **Security and risks** group. You need `infrastructure:reader`. The application columns and rows appear only if you can also read applications. What deals with each deadline has its own rights (see [Handled by](#handled-by)).

## Deadlines

The **Deadlines** view shows one row per item whose support has ended, or ends within the horizon.

What the report watches:

| Type | What ends | Where the date comes from |
|---|---|---|
| **Technology** | A version in use on a server in service, or declared by an application in service | The version's end of standard and extended support, on the [technology](technologies.md#overview) |
| **OS** | A version of an operating system in use on a server in service | The version's end of standard and extended support, on the technology of the **Operating system** family |
| **Application** | An application in service | Its end of support date. Without one, the earliest end of support of its [tracked software](applications.md#tracked-software), with that version in the **Version** column |
| **Hardware** | A physical asset in service | Its end of life or the end of its support contract, shown in the **Version** column |

Retired assets, disabled applications and versions nobody uses are left out. So are [utilities](utilities.md): their ends of support show on their own records.

**Filters**:

- **Type**: tick one or more of the four types. **All types** removes the filter.
- **Horizon**: 6, 12, 24 or 36 months. 12 months by default.
- **Handled by**: tick one or more of **Nothing planned**, **Requested**, **Ends too late** and **Servers not covered**. **All** removes the filter.

**Columns**: **Type**, **Item** (opens the record), **Version**, **End date**, **State**, **Handled by**, **Servers** and **Applications** (how many each item touches).

**State**:

- **Out of support**: every end date has passed.
- **Extended support**: standard support has ended, extended support still runs. **End date** gives the end of standard support, and the state says until when extended support runs.
- **Ends soon**: support ends within the horizon.

**What an item touches**: click a row to unfold the servers and the applications behind its counts, and the projects, requests and tasks that deal with it. Each name opens its record.

- A technology version touches the servers it is installed on, and the applications that declare it or are hosted on a server that carries it (including the virtual machines inside such a server).
- An operating system touches the servers that run that version, the applications deployed on them and on what they contain, and the applications that declare it on their **Operations** tab. Its row opens the technology.
- A piece of hardware touches its servers, what they contain, and the applications deployed on all of them. The hardware itself is not one of its servers.
- An application touches the servers it is deployed on. On a cluster, these are the cluster and its members in service.

The servers of a technology or an operating system are counted as in the **Servers** column of the [technologies list](technologies.md): the servers in service it is installed on, clusters excluded. The servers of a piece of hardware are the assets it carries, clusters excluded. The applications of a cluster still count.

### Handled by

The **Handled by** column shows what deals with each deadline: projects, requests and tasks. You attach them yourself, because a project linked to a technology says neither why it is linked nor which version it concerns.

Which one to choose:

- **A task**: for a simple job.
- **A request**: when the work must go through approval and the roadmap.
- **A project**: when the work is already decided.

**Attach**: click **+** in the column, then either:

- search the open projects, requests and tasks by name or reference, and choose one;
- or choose **New task**, **New request** or **New project** below the list. The name is "End of support: PostgreSQL 14", for example, or the text you typed.

**Create**: a window opens with everything filled in, and one click on **Create** is enough:

- The name and the date. Change them if you need to.
- **Servers** and **Applications**: what the item touches, all ticked. Clear those that this project, request or task does not deal with. The box above each list ticks or clears the whole list.

What you create is linked to the servers and the applications left ticked, and attached to the deadline.

The date proposed is that of the deadline when it is still to come: the due date of a task, the target delivery date of a request, the deadline of a project. While extended support runs, this is the end of extended support.

Attach as many as you need, of any kind: for example a project for the production servers and a task for the last test server. The attachment holds for this deadline alone: another version of the same technology, or the other date of the same piece of hardware, keeps its own.

**Conversions are followed for you**: when an attached request is approved and [converted into a project](portfolio-requests.md#converting-a-request-to-a-project), the project replaces it in the report, marked "From REQ-12". If the request is linked to several projects, they all appear. A task [converted into a request](tasks.md#converting-a-task-to-a-request) is followed in the same way. You have nothing to attach again.

**What the column says**:

- **Nothing planned**: nothing open deals with the deadline.
- **Requested**: only requests deal with it, and none is converted yet.
- **Ends too late**: at least one of them ends after the end of support. The date read is the planned end of a project, the target delivery date of a request or the due date of a task. The last one to end counts. While extended support runs, the date compared is the end of extended support. An item already out of support never carries this mark.
- **Planned**: a project or a task deals with it, and no date is too late.

A project or a task that is **Done** or **Cancelled** no longer counts, nor does a **Rejected** request. If that request came from a task that is still open, the task counts again. When nothing else is open, the row goes back to **Nothing planned** for as long as the item is still in use.

**Servers not covered**: for a technology or an operating system, Kadratis compares the servers of the row with those linked to the projects, requests and tasks that deal with it. When some servers are linked to none of them, the column says how many, such as "2 servers not covered". To cover them:

- link them to one of the projects, requests or tasks already attached: unfold the row and click the link icon at the end of its line. The servers and the applications still missing are ticked in the window, those already linked stay as they are;
- or attach or create another project, request or task for them.

Links added or removed on the page of the project, the request or the task count as well. What you may not read counts too. An application and a piece of hardware are dealt with as a whole: no server is counted for them.

**Unfold the row** to see:

- **Handled by**: each project, request or task with its status, its date and, for a technology or an operating system, how many of the servers it is linked to, such as "3 of 8 servers". The link icon links more servers and applications to it. The cross at the end of the line detaches it. For a project that came from a request, the cross detaches the request.
- **Other linked projects and requests**: those linked to the item, or to the servers counted on the row, for another reason. For servers, the line says how many. They do not count in the column. If one of them deals with the deadline, click **Attach** on its line.
- **Servers**: those that nothing covers are marked **Not covered**.

**Links with the item**: attaching also links the project, the request or the task to the application or the asset. For a technology or an operating system, only a project is linked to the technology. Detaching leaves that link in place. Removing the link in the **Relations** tab does not detach anything from the deadline.

**Rights**:

- To see projects, requests or tasks here, you need the right to read all of them, each kind apart: `portfolio_projects:reader`, `portfolio_requests:reader` or `tasks:reader`. A Business Contributor, who only reads what they take part in, does not have it.
- What you may not read is counted without its name, such as "2 items you do not have access to". The state of the row then rests on what you can read. If you can read none of what is attached, it is **Not visible to you**.
- If you can read none of the three kinds, the column and its filter do not show.
- To attach or detach, you also need `infrastructure:member`, or `applications:member` for an application. To create from the row, you need the right to create that kind of record as well. To link more servers, you need the right to edit that project, request or task.

Attaching and detaching appear in the history of the item and in that of the project, request or task.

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

**Export table** downloads the list on screen as a CSV or Excel file: the deadlines with the current horizon, type and **Handled by** filters, or the missing data. Headers follow the language of your screen, and dates are real dates in the Excel file, which adds a **Parameters** sheet. If you see the **Handled by** column, the deadlines end with six more: **Handled by: references**, **Handled by: names**, **Not visible to you** (how many more you may not read), **Latest planned end** (the last date among them), **Handling** (the state) and **Servers not covered** (their names). See [Reporting](reports.md#export-options). **Print / Save as PDF** prints the report.

## Ask the assistant

[Kad](ai-assistant.md) reads both views, **Deadlines** and **Missing data**, with the same rights as the report. It names each item by its reference (`APP-4`, `AST-12`, `TEC-3`) and reads one horizon at a time: 6, 12, 24 or 36 months. Kad lists the deadlines 30 at a time and can read the following pages; its counts and totals cover every deadline. When you cannot read applications, Kad says that it left the application rows out.

Kad also reads what deals with each deadline: the projects, requests and tasks, their references and names, the state of the deadline and the servers not covered. It names the other linked projects and requests apart. It can filter and count the deadlines on that. It says when some of them are outside your rights.

With your approval, Kad attaches a project, a request or a task to a deadline or detaches it, with the same rights as on the page.

Kad can also add technology versions and correct their support dates, with your approval. The end of support of an application is a field of the application: Kad changes it as it changes the application, with the rights of the [Applications](applications.md) page.

Ask, for example: "Which applications reach their end of support in the next six months?", "End of support deadlines for the next twelve months, by type", "Which end of support has nothing planned?", "Which servers does no project or task cover?", "Attach PRJ-12 to the end of support of PostgreSQL 14", "Which records should I complete for the End of support report?", "PostgreSQL 16 ends its support on 31/12/2028" or "Clear the end of extended support date of version 14 of TEC-3".

## Tips

- **Clear the missing data first**: a server without its technologies, or a version without a date, never shows up in the deadlines.
- **Look 24 months ahead**: set **Horizon** to 24 months and **Handled by** to **Nothing planned**. The list shows the items that still need a decision, in time to plan a budget. Create the task, the request or the project from the row.
- **Use the catalog**: technologies added from the catalog come with their end of support dates. They come from endoflife.date, or from the publisher's official pages for the products Kadratis maintains (see [Versions from the catalog](technologies.md#versions-from-the-catalog)).
