# Kad

Kad is Kadratis's built-in chat assistant. It is connected to the same data you already work with (applications, assets, technologies, incidents, projects, requests, tasks, contracts, knowledge documents, and master data), so you can ask questions in plain language instead of clicking through several screens to find an answer.

Kad does not replace the rest of the application. It is a faster way to summarise context, locate records, draft text, or prepare changes. Sensitive operations are always shown as previews you must approve before anything is written back into Kadratis.

!!! note "Kad vs AI Agents"
    Kad is the interactive assistant **you** drive: you ask, it answers, and you approve one change at a time. **AI Agents** are different: they are autonomous helpers that watch your service desk and propose or handle ticket work on their own, within the approval limits you set. See [AI Agents: Overview](agents-overview.md).

## Where to find it

- Module: **Kad** (top navigation)
- Route: `/ai`
- Permission: `ai_chat:reader` lets you open the chat workspace and start conversations
- Feature flag: requires the chat surface to be enabled on your instance. If it is turned off, the workspace shows a notice instead of the chat UI.

The workspace is also available to administrators with `ai_chat:admin`, who can see and moderate everything regular users do.

### Before the included model is accepted { #included-model-acceptance }

On the hosted service, Kad can run on the Kadratis included model. Before it does, an administrator accepts the provider and where it processes data. New trial workspaces start in this state, with Kad turned off.

Until then, Kad's page opens normally with its suggestions. A box takes the place of the message field: *I agree that {provider} ({location}) processes my questions and the data they concern for Kad's answers. They are not used to train its models.*, followed by *Another model, or turn it off: Administration › Kad*.

- An administrator of the Kad settings ticks the box. This turns Kad on and records the acceptance, with who accepted and when. The message field then appears.
- Anyone else reads *Kad is waiting for an administrator to turn it on.*

Administrators can also accept on the [Kad Settings](ai-settings.md#confirming-the-kanap-included-model) page. Organizations that use a model of their own never see this box.

!!! note "Chat turned off"
    When an administrator turns chat off under **Administration › Kad**, a person who may use the chat still opens this page, and the Kad entry stays in the top navigation. The page says *Kad is turned off for this workspace.* An administrator of the assistant also sees *Turn it on in Administration › Kad*, which opens the Kad settings. Anyone else sees *Ask an administrator to turn it on.* A person without the chat right sees the access denied page. While the included model waits for its acceptance, the page shows the acceptance box instead, even with chat turned off: see [Before the included model is accepted](#included-model-acceptance).

## Starting a conversation

When you open Kad for the first time, you land on a welcome screen with:

- A short tagline ("Kad is ready") and a description of what you can ask
- A **Try asking** section with sample prompts you can click to send
- The composer at the bottom, ready to accept your first message

Click any suggestion to either send it directly, or (for prompts that contain an `@` placeholder) drop the suggestion into the composer so you can finish it.

When a path was chosen for the workspace at its first opening, during the trial, the suggestions start with its two questions, among those you may read, then the usual ones, five at most:

| Path | Questions |
|---|---|
| IT budget | *What are the main savings opportunities in IT OPEX?*, *Which budget lines have no owner?* |
| IT landscape map | *Which technologies reach their end of support within six months?*, *Which critical applications have no recovery plan?* |
| Portfolio | *Which projects are over budget?*, *Which requests are waiting for a decision?* |

Type a message and press **Enter** to send. **Shift+Enter** inserts a new line. The send button is disabled while there is nothing to send and morphs into a red **Stop** button while Kad is responding.

## The conversation list

The left sidebar lists your past conversations. Use the menu icon in the top-left of the chat area to collapse or expand it.

The list contains:

- A **New conversation** button at the top
- A search field that appears as soon as you have at least one conversation
- Conversations grouped by date: **Today**, **Yesterday**, **Last 7 days**, **Older**

Each row shows the conversation title (or **Untitled** when none has been set yet). Hover or focus a row to reveal:

- A pencil icon: **Rename** the conversation. Double-click the title to do the same thing.
- A trash icon: **Delete** the conversation. The conversation and its messages are deleted. This cannot be undone. If you delete the conversation you currently have open, Kad switches to a fresh empty chat.

Search filters the list by title as you type. Renaming and deleting are saved immediately.

## Writing a message

The composer is the main control point of the workspace. It supports:

- Multi-line text up to 10 visible rows before it scrolls
- Attachments: images (PNG, JPG, GIF, WEBP) and spreadsheets (.xlsx, CSV)
- `@`-mentions of Kadratis records
- A keyboard hint reminder ("Enter to send · Shift+Enter for new line")

### Attaching images and spreadsheets

You can attach images (PNG, JPG, GIF, WEBP) and spreadsheets: Excel workbooks (.xlsx) and CSV files. There are three ways to add them:

- Click the paperclip icon (**Attach a file**) and pick files from your computer
- Drag and drop files onto the composer (a hint overlay confirms the drop target)
- Paste a file directly from the clipboard

Each pending image appears as a thumbnail above the text. Each pending spreadsheet appears as a small tile with its name and size. Click the small **X** to remove one. A message holds up to 8 attachments, images and spreadsheets together. Once the limit is reached, the paperclip is disabled until you remove or send the current attachments.

Images are uploaded with your message so Kad can describe them, compare them, or extract details.

Kadratis reads a spreadsheet when you send the message:

- A file can hold up to 5 MB and 20,000 rows. Only the first sheet of a workbook is read.
- A file that cannot be read (damaged, empty, old .xls format, too large) is refused at once with the reason. The message is not sent.
- Kad receives a summary of the file: the column headers, the type of each column (text, number or date), the first ten rows with their line numbers in your file, and the number of rows. For a longer file, it also receives the values that repeat in the text columns, such as suppliers or categories, within a limit. It can describe the file, say what each column holds and spot problems in the first rows. It does not see the other cells of the rows after the first ten.
- The summary stays attached to the message for the rest of the conversation.

### Importing a spreadsheet

Attach a spreadsheet and ask Kad to import it into a Kadratis list: applications, assets, projects, requests, tasks, incidents, budget lines, contracts, suppliers, contacts, companies, departments, cost centers, accounts, analytics dimension values, business processes, working-day calendars, or the technology links of servers and applications. You need the right to import that list. Without it, Kad names the right you lack, with the words of **Administration › Roles**, and prepares no preview. It does not create the rows of your file one by one either. A record you describe in writing is still created as usual. With the right, Kad matches the columns of your file to the columns of the list's import and shows a preview:

- Each column of the import, with the file column it reads (or one value for every row), how sure Kad is and how many values it read. Then the values it could not read, the file columns it leaves out, what it supposed, and the first rows as they will be imported. In a task file, the **Owner** column fills the assignee, unless the file also has an **Assigned to** column.
- The **Import check**: the same check as the list's own import. It counts the rows to create and to update, names each record a row updates by the line of your file and its reference, with each value it changes, before and after, and lists the errors and warnings with the line numbers of your file.
- For budget lines and applications, a new row that looks like a line or an application you can read is left out by default. The preview lists these rows under **Looks like an existing line** or **Looks like an existing application**, as the list's import does: choose **Create anyway**, or **Update BL-12** or **Update APP-12**, for a row or for all of them. Each reference opens its record, and Kad names these rows before you approve. See [Rows like an existing line](budget-file.md#lookalike-lines) and [Rows like an existing application](applications.md#lookalike-applications).
- When the file creates and changes nothing, for example a file already imported or a file whose rows are all left out, the preview says "Nothing to import." and **Approve** is unavailable. The preview stays open, so you can still choose **Create anyway** on a row left out.
- When the check finds errors, **Approve** is unavailable and **Approve all** leaves the preview out. Tell Kad what a value stands for, or correct your file and attach it again. Kad prepares a new preview, which replaces the previous one.
- **Approve** runs the import with your own rights, as the list's import would. The right is the one that import asks for, as **Administration › Roles** names it: for example **Admin** on **Applications** to import applications, **Contributor** on **Incidents** to import incidents. The preview then shows what was created and updated. The **History** tab of each record created or updated shows the change as made by Kad for you.
- Each import finds the records your file names as the list's import does, for example a supplier written with other accents. See [Names of records](csv-files.md#names-of-records). A budget file also matches a value of a recommended dimension written in another language. Kad can propose an existing record for a name your file writes otherwise. The check takes the proposal only when the record exists and you can read it. The check shows the matches under **N values matched**, with **Undo** on each one, and marks **Proposed by Kad** on a record the check would not have found alone. A value the check matches by itself, for example `Logiciel` for `Software`, shows as the check's own match, even when Kad proposed the same record. A proposal the check does not take is listed as refused. See also [Check, then load](budget-file.md#check-then-load).
- When you have the right to create suppliers (**Member** on **Suppliers**), the preview shows the **Create missing suppliers** box, ticked when it opens. The check lists the suppliers the approval creates. With the box unticked, or without that right, a missing supplier is an error. A new line without a company is paid by the company of its cost center, or by the workspace's only company.
- Each choice you make on a preview checks the file again and gives a new preview in the same place: a match you undo, or **Create anyway** or **Update** on a row left out. The new preview has no **Assumptions**: Kad wrote them before your choice. On a budget file, a column whose match you undo loses Kad's note, which comes back with **Match again**.
- In every import, a blank cell or a column your file lacks keeps the value stored on a record the file updates, and `-` clears it, as in the list's import. For applications, assets, projects, requests, tasks and incidents, a name Kadratis does not find also keeps the stored value, with a warning. Except for budget lines, Kad reads every column of your file that the list's import would read, unless you ask it to leave the column out. Ask Kad to clear a value and it writes `-` for you. The check counts the values the approval clears, for example "3 values will be cleared". See [Empty cells and `-`](csv-files.md#empty-cells-and-clearing).
- For companies, departments, suppliers and contacts, a column of references as their export writes it (`COMP-12`, `DEPT-4`, `SUP-12`, `CTCT-4`) names the record each row updates, as in the list's import. The check lists each record that will be renamed or move to another company, and each contact whose email address will change. When a value of that column lacks the prefix, as in a column of row numbers, Kad reads none of its values and matches the rows by name, or contacts by email.
- For contracts, a column of references (`CTR-12`) names the contract each row updates in the same way. The check lists each contract that will be renamed or move to another supplier. Without the prefix, Kad matches the rows by name and supplier.
- For incidents, the **Ref** column of an export (`INC-12`) names the incident each row updates, so a register exported and imported again creates no incident. Without the prefix, Kad reads none of its values and each row creates an incident. A reference that names no incident you can see refuses the row, as in the list's import.
- An incident file's times are read in the time zone their column header names, as the export writes it (`Detected (Europe/Paris)`). A header that names none is read in your own time zone, and the preview says so under **Assumptions**.
- For the technologies of servers and of applications, a server, an application or a technology is named by its reference only with its prefix (`AST-12`, `APP-3`, `TEC-5`). In a column of row numbers, Kad reads none of the values and finds each record by its name.
- When a column that expects email addresses is matched to a column of people's names, the preview says it once: "This column contains names: the import expects addresses." Give Kad the addresses of these people, or ask it to leave the column empty. The import finds people by their address only.
- A list your file spreads over several columns, for example three **Labels** columns, fills one column of the import. Kad joins the values of each row in the order of the file, each one once. This works for the columns that take several values: the labels of a task, the aliases and clusters of an asset, the access methods, data residency, companies, departments and deployments of an application, and the expected units of an account.
- The **Download file (.xlsx)** button, next to **Reject**, gives the file Kad prepared, as an .xlsx file in the format of the list's import: the columns of the import, your values as the import reads them (list codes, dates), one row per row of your file. You can complete it and import it with the list's own **Import** button. The [Audit log](audit-log.md) records each download, as for any export.
- For budget lines, every row creates a new line, except the rows left out or set to update the line they look like. For applications, a row that would create an application follows the same choices.
- The [Audit log](audit-log.md) records each import made through Kad, with the file name and the counts, under the source **AI assistant**.
- The AI model receives only the summary of the file (headers, column types, first ten rows, values that repeat in the text columns) and the counts of the check, with the code and the column of each error. For budget lines it also receives the values of the workspace's dimensions, the line numbers and references of the rows that look like existing lines, and the values the check matched or could not match, with the closest names in the workspace. For applications it receives the line numbers and references of the rows that look like existing applications. For every list but budget lines it receives the line number, reference and name of each record a row updates, and the names of the columns that change. The other cells and the messages of the import stay on the preview.

### Mentioning records with `@`

Typing `@` opens the **mention picker** above the composer. It lets you reference any Kadratis record you have access to, with two complementary modes:

- **Type-token prefix**: short codes that map to a single entity family. Examples:
  - `@T-5`: task with the reference T-5
  - `@DOC`: recent knowledge documents
  - `@APP backup`: applications matching "backup"
  - `@BL-12`: the budget line with the reference BL-12. `@BL` alone lists budget lines of both types. The former numbers still work: `@OPX-12` or `@CPX-3` finds its line
  - `@SUP-3`, `@COMP-1`, `@CTCT-2`, `@DEPT-4`, `@CTR-2`: the supplier, company, contact, department or contract with that reference
  - `@MEM-4`: the contributor with that reference. `@MEM` alone lists the contributors
  - `@PRJ`, `@REQ`, `@INC`, `@TEC`, `@AST`, `@CONN`, `@INT`, `@LOC`, `@CTR`, `@COMP`, `@CTCT`, `@DEPT`, `@SUP`, `@BP`
- **Plain text**: anything else (`@payroll`, `@server-2`) runs a cross-type search ranked by relevance. It also finds budget lines by the names of their analytics values.

Use the arrow keys to move through the suggestions, **Enter** or **Tab** to confirm, **Escape** to dismiss the picker. Results are grouped by entity type (Knowledge, Tasks, Projects, Applications, Assets, Contracts, and so on) so you can tell at a glance what kind of record you are about to insert.

When you confirm a suggestion, the composer keeps showing a readable label (`@DOC-152`, `@SAP S/4HANA`). When the message is sent, each mention is expanded into a real link Kad can follow back to the source record.

### Editing or regenerating a message

Hover any of your previous messages to get message-level actions:

- **Copy**: copy the message text to the clipboard
- **Edit**: re-open the message in an inline editor; saving sends the new version and truncates everything that came after it (the conversation reruns from that point)
- **Regenerate** (on assistant replies): ask Kad to produce another answer to the same prompt

Editing is the right tool when you realise your earlier question was unclear. Regenerating is the right tool when the question was fine but the answer was not.

## How Kad replies

Kad streams its answer character by character. While streaming:

- The composer stays usable so you can prepare a follow-up
- The send button shows a red **Stop** icon. Clicking it cancels the in-flight response
- A small "Using tools…" indicator appears when Kad is searching Kadratis, fetching a document, or running another tool call
- The number and type of tools used are summarised under the answer once it is complete

When the stream finishes, focus jumps back to the composer so you can keep the conversation moving without reaching for the mouse.

Images stored in Kadratis, such as attachments, display as usual. An image hosted on another website does not load by itself, in an answer, in your own messages or in the preview of a proposed change. It shows as a link with an image icon: click it to open the image in a new tab. Nothing is requested from that website until you click.

### Tool calls { #tool-calls }

Kad uses a small set of internal tools to answer questions: `Search all`, `Search knowledge`, `Get document`, `Get entity context`, and a handful of others. Each tool call shows up as a compact line under the message ("used Search all · 8 results"). You usually do not need to read the tool details, but they are there if you want to see exactly which records the answer was based on.

When you ask where a setting is set, Kad first looks it up among the settings pages (`Find a setting`). It gives the page with its menu path in your language, and says whether you can open it and change its settings. When you can open it, it links the page. When you cannot, it names the page, the right you need and that an administrator of your workspace gives it, without a link to the page. A setting of the installation that the platform operator manages outside your organization is named as such, without a screen. When no settings page names the setting you ask about, Kad says that it did not find it, and may name a page on the same subject as a lead. Looking up a setting changes nothing. Asked to change a setting it has no action for, Kad gives you the page where you can do it.

When you ask how to do something in Kadratis, such as the steps on a settings page or of a task, Kad reads the user manual of your Kadratis version, in your language (`Browse the user manual`, `Read the user manual`). It describes the screens as the manual does and links the section it read on doc.kadratis.com. When the question does not clearly aim at a Kadratis screen, for example how to clear a print queue, Kad also searches the documents of your workspace that you can read, and cites the one that answers.

`Search all` finds budget lines by the names of their analytics values, and tells Kad which values each line holds. Kad names a budget line by its `BL-12` reference, and its links open the line. A number alone, such as 21, means `BL-21`. The former numbers still work: `OPX-12` or `CPX-3` finds its line.

Kad reads OPEX and CAPEX lines together. A question that names neither type covers both, and Kad can filter or group the lines by type.

Kad lists and reads technologies for users who can read the infrastructure. It can filter them by family, publisher, version, owner, end of support, number of servers or missing vulnerability identifiers, and read a technology's versions, servers, applications, owners, support contacts, web links and vulnerability alert settings. It names the catalog entry that a technology typed by hand looks like, and the links that can move to a catalog version. It also reads the two views of the [End of support](end-of-support.md#ask-the-assistant) report and the version and dates of each application. Asked about a server, an application or a technology by its name, without its reference, it also reads the related records. Ask, for example: "Which technologies have no IT owner?" Assistants connected over MCP get the same answers.

When vulnerabilities are followed, Kad also lists, counts and reads the vulnerabilities, for users who can read the infrastructure. One item is a CVE on one version of a technology, as on the [Vulnerabilities](vulnerabilities.md) page. Kad can filter them by severity, exploitation, state, alerts, technology, publication date, asset or application. It can also keep the technologies in use in the estate, or the rows that no longer match. It counts them by severity, technology or version, in rows and in distinct CVE, as the page does: "117 rows (112 CVE)". Unless you ask otherwise, Kad keeps the vulnerabilities still to review that are in the alerts, as the page does. It also says when Kadratis last read the NVD, CVE.org and the fixes announced by vendors, and whether the last read failed. For a technology, it says that there is no known vulnerability only after a search that succeeded. Otherwise it gives the reason, for example that the technology has no identifier. It also reads the published vulnerabilities of the versions nothing uses. The servers and applications a vulnerability reaches follow direct links, as the page counts them (see [What Kadratis counts](vulnerabilities.md#what-kanap-counts)). On assets and applications, Kad reads how many vulnerabilities are still to review and how many are critical or high. It also says what to update first, as the [To update](vulnerabilities.md#to-update) tab does: the version to move to, and how many vulnerabilities it closes. It says where an exact number is missing and which vulnerabilities it may settle, and compares two records of the same version CVE by CVE. Ask, for example: "Which critical applications are reached by an exploited CVE?" or "What should we update first?" Assistants connected over MCP get the same answers.

Kad lists, counts and reads incidents. It filters them by asset, application or technology, groups them by linked record or by month, and reads the time to resolution. A restricted incident you cannot see appears nowhere. See [Ask the assistant](incidents.md#ask-the-assistant).

Kad reads contracts as the [Contracts](contracts.md) list shows them: the state of the current term (to decide, in progress, renewed, ends without renewal, expired), the next due date and the cancellation deadline, with the decision window of your workspace and the renewal decisions already recorded. It also reads what a contract covers: its applications, assets, technologies and budget lines. Ask, for example: "Which contracts are to decide, and which applications do they cover?" or "Which contracts cover APP-8?" Assistants connected over MCP get the same answers.

Kad reads interfaces by instance, as the **Instances** tab of an interface shows them. In a list, it filters and counts interfaces by the environment of their instances or by the environments these really use, such as QA instances running on Prod deployments. In the detail of an interface, it reads each instance flow by flow: both deployments, a gap between environments, the jobs with their place, settings and linked messages, and the network links when you can read the infrastructure. It also reads the content of the mapping rules, and finds an interface by the name of one of its jobs. The source and target addresses and the monitoring URL of a job are not sent to it: read them in the window of the job, on the **Instances** tab. Assistants connected over MCP get the same answers.

Kad names a record by its reference, such as `APP-8`, `BL-14` or `COMP-3`, or by its name when it has none, such as a business process. The reference or the name links to the record's page when you can open it. You can ask for a record by its reference too, for example "Show me COMP-3."

Kad names a contract by its reference, such as `CTR-5`, with a link to its page when you can read the contracts.

For a renewal task, give Kad the contract reference and the day you want the reminder. Check both on the approval card. Once you approve, the task appears on the contract with that due date.

Kad names a record linked to the one you ask about only when you can read its module, as the record's page does: the applications of a project need the applications, its assets the infrastructure, its business processes the business processes, its source requests the requests. A Business Contributor only gets the projects, requests and applications they take part in. The servers an application runs on are the exception: they come with the application, as on its **Deployments** tab. Asked about a person, Kad gives what the users list shows you: an administrator of users gets the full profile, everyone else the name, email and status. Assistants connected over MCP get the same answers.

An administrator of users with access to all data reads with Kad what **Administration › Roles** and **Administration › Data access** show. A reader of the organization with access to all data reads the roles too. Kad lists the roles, the number of people in each and the rights each role gives, with the words of the Roles screen. It says who is limited to which companies, cost centers or groups, in Read or Edit, who is limited with no node, and who sees a company. The users list also carries every role of a person and their access. Ask, for example: "Who is limited to Alpha Spain, and in which access?" or "Which roles give the Admin level on budget?" A person whose own access is limited does not read these, even as an administrator of users, and Kad says so. Kad changes none of them: a person's data access, their roles, the rights of a role, and creating or deactivating a person stay on the **Administration** screens. Assistants connected over MCP get the same answers.

Kad reads the [history](record-history.md) of a record, as its **History** tab shows it, for anyone who can open the record. Ask, for example: "Who changed the amounts of BL-12?" A record without a History tab has no history in Kadratis: Kad says so and does not rebuild one from other data. The history of a person or of a role is read by an administrator of users with access to all data, as the **History** tab of the user window and the **History** button of the Roles page show it. Assistants connected over MCP get the same answers.

When Kad adds up budget amounts, a line whose currency has no exchange rate for the year is left out of the sum. Kad then says which currencies and years it left out. Assistants connected over MCP get the same answer.

Kad reads the staff figures of the [Cost per FTE](reports.md#cost-per-fte) report for each year and budget column: the cost and FTE of the lines in people or days, the cost of the lines priced per day and the days they buy. Kadratis computes the cost per FTE and the average daily rate per supplier, company, cost center or any other grouping, as the report does, and Kad quotes them. Ask, for example: "What are the external FTE and the average daily rate per supplier in 2026?" When you name neither OPEX nor CAPEX, Kad answers for both types. Assistants connected over MCP get the same answers.

Kad also gives the figures of other budget reports. With read access to accounts, it totals the budget by consolidation account, as the [Consolidation accounts](reports.md#consolidation-accounts) report does. Without it, Kad says that this needs the right on accounts. It measures several columns or years in one answer and adds a second grouping, for example the budget, revision and expected landing of each company, or each supplier over three years. It finds the largest increases or decreases between two columns, 10 by default, as the [Top increase / decrease](reports.md#top-increase-decrease) report does. It gives the FTE month by month with the average and the peak month, as [Staffing by month](reports.md#staffing-by-month) does. Ask, for example: "Which lines rise the most from the 2026 budget to the revision?" or "What is the budget of each supplier in 2025, 2026 and 2027?" Kad reads every budget line, while the reports read the lines still active on 1 January of the year before the first year shown, so a line that ended earlier can make a figure differ from the report. Assistants connected over MCP get the same answers.

Kad reads the **Quantity and price entry** and **Expected units** settings of an account, and names the units as the **Budget** tab does. With the right to edit accounts, it changes them after your approval. It finds the budget lines whose **To check** column holds **Quantity and price**, **Account not in the company's chart**, **Run or build** or **Linked values**, and says for one line which account expects quantity and price and which columns are to check, which chart of accounts its account belongs to and which chart its paying company uses, or which value proposes what the line does not hold. Assistants connected over MCP get the same answers.

With read access to Reporting, Kad reads the chargeback as the [Global chargeback](reports.md#global-chargeback) and [Company chargeback](reports.md#company-chargeback) reports show it: the amount charged to each beneficiary company and department, what each company pays, the net, the ratios per user and to turnover, and the lines charged to one company. When you name neither OPEX nor CAPEX, it covers both types. Kad repeats the warnings of the report, such as a line it could not spread, a line without a paying company or an amount without an exchange rate. When your data access is limited, the figures cover the lines you can read, without the group total, and Kad lists the lines charged to a company only for the companies of your access. Assistants connected over MCP get the same answers.

Kad reads four kinds of reference data, as their screens show them. It changes none of them.

- **Cost centers**, with read access to cost centers: the tree of groups and cost centers, the company and the budget holder of each node, and the number of OPEX and CAPEX lines that use it. Kad lists every node under a group, at every level, or only the nodes directly under it.
- **Working-day calendars**, with read access to working-day calendars: the working days of a year, month by month, and the public holidays of a standard calendar. Kadratis computes the total of the year, and Kad quotes it. A country without a calendar in your workspace has none, and Kad does not compute its days.
- **Analytics dimensions**, with read access to analytics: the settings of each dimension (the line types it applies to, whether a value is required, whether anyone can add a value), its number of values and the lines that use it. A required dimension counts as required only while it is enabled.
- **Exchange rates and the reporting currency**, with read access to the budget: the reporting currency, the default currency, the allowed currencies, the rate of each currency for each year with its source, the rates entered by hand and the missing rates.

A rate is the amount in the reporting currency for 1 unit of the currency. In a workspace that reports in euros, a rate of 0.89 for USD means 1 USD = 0.89 EUR. Kadratis computes the inverse rate and the rate between two other currencies, such as USD to CHF, and Kad quotes them.

Without the right a kind of reference data needs, Kad names the missing right. When your data access is limited, you read all the reference data, as on the screens. Only the counts of budget lines cover your access, and the currencies listed with their rates are those of the lines and contracts you can read.

Kad reads the history of a cost center, a calendar or a dimension as its **History** tab shows it. `Search all` finds a cost center, a calendar or a dimension by its code or its name. It does not search exchange rates: Kad lists them instead.

Ask, for example: "Which cost centers sit under Group IT?", "Who is the budget holder of FR-TRV-600?", "How many working days are there in France in 2026?", "Which dimensions are required?" or "What is the USD rate for 2026?" Assistants connected over MCP get the same answers.

With read access to the portfolio settings, Kad reads the contributors as **Portfolio › Contributors** shows them: the person, their job title, team, manager and contract type, their availability in days per month and per week, their skills with their level, their default classification, their notes and the project days they logged. Kad finds a contributor by their reference, such as `MEM-4`, or by name. Kad names a contributor's default company only when you can read the companies. If you can read the portfolio but lack access to its settings, you can still ask Kad for the history of your own contributor record. Ask, for example: "Who is MEM-4?" or "Which contributors are experts in SAP?" Assistants connected over MCP get the same answers.

Ask Kad or an assistant connected over MCP “Which projects are likely to finish late?” or “When will the infrastructure team have half its capacity free?” They read the [portfolio roadmap](portfolio-planning.md) as it appears when you open it. They can show forecast finish dates, missed deadlines and the projects taking up a team’s time in a given week. A team has half its capacity free from the first week when its planned work stays at or below half its project capacity. You need read access to planning and projects. To see names or ask about one person’s workload, you also need read access to portfolio reports.

Ask “Why does PRJ-5 finish on that date?” to see which dependencies, competing projects or limits on weekly capacity affect the forecast. Ask “What needs completing on the roadmap?” to find missing estimates, unassigned work or contributor profiles to check. You can also ask which version is in force, when it was validated and which settings it uses. If no version has been validated, Kad tells you which settings are in use.

Kad reads the cost of a project or a request as the **Costs** tab shows it to you (see [Costs](portfolio-projects.md#costs)): the estimate, the actual and the expected landing by fiscal year, the linked budget lines with their share, and the entered costs. For a project, it also reads the budget, the variance and its causes. A budget that is not frozen yet is said to be not frozen, with no variance. Without the **Portfolio costs** right, Kad says that the cost is not readable with your rights, and gives the effort in days. With the **Reader** level, it gives the totals and the time by contract type, and says that the cost of each person needs the **Detailed reader** level. From **Detailed reader** up, it also gives each person with their daily cost. When your data access is limited, the lines outside your access count in one amount, without their name or reference. Kad does not read or change the daily cost of a contract type or the one on a contributor profile (see [Portfolio Settings](portfolio-settings.md#daily-cost)). Ask, for example: "What is the expected landing of PRJ-5?" or "Why is PRJ-5 over its budget?" Assistants connected over MCP get the same answers.

With the **Member** level on Portfolio costs, Kad sets the share of a linked budget line for one fiscal year, in percent, in amount, or as the whole line. It can also clear the year, which then takes the last percentage of an earlier year: the preview tells which one (see [Budget lines](portfolio-projects.md#budget-lines)). It also adds an entered cost, with its label, its value of the **Cost pool** dimension and an amount per fiscal year. Each change comes as a preview that you approve. Ask, for example: "Set the share of BL-12 on PRJ-5 to 30 % in 2026." Kad links a budget line to a project or a request with the record's other links (see below). Freezing the budget or freezing it again, changing or deleting an entered cost, ticking the members a line covers and the daily costs stay on the **Costs** tab. Assistants connected over MCP read only.

Totals come from Kadratis. A list of budget lines or contracts comes with the total of every matching record, all pages included, and with the total of the records listed, so Kad quotes one of them or asks Kadratis for a sum. Asked for the ten largest lines and their total, Kad gives the total of those ten. When your data access is limited to some companies or cost centers, Kad says that its counts and totals cover your access, and does not present them as the total of the workspace.

When Kad tries a filter value that a field does not take, for example "active" for the status of an application (which is "enabled" or "disabled"), Kadratis refuses it and lists the accepted values. Kad then searches again with the right value.

When you ask for a change your role does not allow, Kad names the right you are missing, for example "you need the right to modify projects". An administrator adds it to your role.

For the values of the lists of [IT Landscape Settings](it-ops-settings.md), such as the category or the access methods of an application, the type of a server, the protocol of a connection or the role of a server in a deployment, Kad takes the name shown on screen, in English, French, German or Spanish, or the code. It refuses a value with **Stop offering** ticked, unless the record already has it, as its page does. It refuses an unknown value too, and lists the values allowed.

Kad makes only the changes your screens let you make, on the records you can reach there. With the right to contribute to projects, you can have Kad change the purpose of a project and its links to applications, assets, budget lines and business processes. The right to contribute to requests covers the same links on requests. A Business Contributor makes these changes only on the projects and requests they take part in. Linking a record needs the right to read its module, and linking a business process the Member level on business processes. Renaming a project or changing its other fields needs the right to modify projects, as on the project page. When Kad adds or removes a link, such as a contact, an application or a web link, the **History** tab of each record concerned shows the change as it does when you make it on the screen, with Kad for you as its author.

With the Contributor level on incidents, Kad logs an incident, changes its fields, moves its status forward up to Closed, adds notes to the journal and links assets, applications and technologies. With the Member level on tasks, it creates a follow-up task on an incident. With the Administrator level on incidents, it reopens or cancels an incident, with a reason, and turns its restriction on or off. Closing freezes the incident. Deleting it stays on its screen. See [Ask the assistant](incidents.md#ask-the-assistant).

With the Member level on Knowledge, Kad creates a document, changes its text and its properties, links it to records and publishes it. On a published document, a change of the title, the summary or the text waits in the unpublished changes: the published text stays the same until you publish the document or approve its publication by Kad. See [Knowledge](knowledge.md).

With the Member level on infrastructure, Kad creates a technology, adopts it from the Kadratis catalog, creates it from a name published on CVE.org or completes a technology typed by hand by linking it to its product, from the catalog or from CVE.org. For a catalog entry already in your technologies, even renamed, Kad prepares no second technology: it names yours with its reference and current name, and offers to open or change it. It changes its fields, adds versions and changes their dates, links it to applications and servers, moves the links of a typed version to the catalog version, adds or removes its owners, support contacts and web links, and turns its vulnerability alerts on or off, for the whole technology or one version. Linking an application also needs the right to read applications. Adding a support contact needs the right to read contacts. Ask Kad to undo a change it made in the conversation: it prepares a preview that puts things back. Creating or adopting a technology and moving links to a catalog version cannot be undone, and a version added along the way stays. Deleting a technology or a version, attachments, vulnerability identifiers and running the vulnerability matching again (**Refresh**) stay on the screens. See [Ask the assistant](technologies.md#ask-the-assistant).

Kad also reads the [utilities](utilities.md) and the [tracked software](applications.md#tracked-software) of applications and, with your approval, creates, changes and deletes a utility, links a utility to its product, changes the type of a record, chooses the tracked software of an application, and merges into it a technology or a utility that is the same product. When an application and a technology have the same name, it asks which one you mean. Three of these changes cannot be undone: an application that leaves its tracked software, a merge, and an application turned into a technology or a utility.

With the same level, when vulnerabilities are followed, Kad changes the state of vulnerabilities to **To review**, **Handled** or **Not affected**, with a note if you give one. Name a CVE to change all its rows, add a technology or a technology and a version to narrow it, or describe the rows with the filters of the page. One change covers 5,000 rows at most, as on the page. The preview says how many rows and CVE change. **Accepted** is not a state: Kad offers **Handled** with a note, or **Not affected**. Ask Kad to undo the change in the conversation. Ask, for example: "Mark CVE-2024-3094 as not affected on TEC-3, the package is not installed". See [Ask the assistant](vulnerabilities.md#ask-the-assistant).

With **Member** access to Applications, ask Kad to add, change or remove [instances](interfaces.md#instances) and their flows. You can move an instance to another environment and keep its deployments. The preview shows changes to applicable mapping rules and any differences between environments.

With the same access, Kad adds a [job](interfaces.md#jobs) to an interface, changes or removes it, and links or unlinks a message. A change to a job applies to every interface that uses it, and the preview names them. Kad cannot undo these changes: ask for a new one.

For a route change, tell Kad what to do with the mapping rules tied to the old flows. Review any removals on the approval card. Assistants connected over MCP have read access only.

When Kad creates a budget line, it asks whether the line is OPEX or CAPEX if you did not say. It does not change the type of an existing line: use **Change type...** in the line's workspace (see [Changing the type](budget-lines.md#changing-the-type)). Kad sets the contract of OPEX lines only. A CAPEX line reaches its contracts through the links of its **Relations** tab.

Kad writes totals only. When the account of a line expects quantity and price entry, its budget previews warn before approval that the line will be to check, under **To check**: the amounts of a line, a new line with amounts, a change of account or of the end of validity, and a change in bulk. When the account also expects units, the warning says them. A change of account also warns for a column built from calculation lines with none in those units. Complete the quantity and price lines on the line's **Budget** tab. See [When the account expects quantity and price](budget-lines.md#quantity-and-price-expected).

### Changing records in bulk { #changing-records-in-bulk }

Kad changes one field on many budget lines or applications at once, as **Change the selection** does on the list. It needs the same right: the Member level on budget, or on applications. Name the records with a filter of the list, such as a supplier or a cost center, or with their references (`BL-3`, `APP-7`). Use one or the other in a request. Two records that take the same value are enough: Kad prepares one preview for the whole change. A filter takes the enabled records, unless it names a status. Retired applications stay out, unless it names a lifecycle.

- On budget lines: the cost center, the account, the paying company, the supplier, the IT owner, the business owner, run or build, or the value of a dimension.
- On applications: the business owners or the IT owners (the people you name replace those of the role), the category, the lifecycle, the business criticality or the cyber criticality.

Ask, for example: "Move the lines of supplier Acme to cost center IT-01" or "Make Claire Martin the IT owner of APP-3 and APP-7".

The preview shows the records targeted, the field and its new value, how many records change, how many already have this value and how many are refused, with the reason. On budget lines, it also says how many lines will show in the **To check** column, for example "To check: 3", and says it again after approval. It lists each record it changes, up to 200: its reference, which opens the record, its name, its value before and its value after. Beyond ten records, the link below the list shows the rest. Records you may not change are not in the list: the preview counts them with the reason.

Each record in the list has a box. Clear it to leave the record out. The record stays in the list, and you can tick it again. The count above the list follows each change, such as "2 kept of 3". If more records have entered the selection since the preview and it would list more than 200, the boxes stop working: ask Kad for a new preview. **Approve** applies the change to the records you kept. When every record is left out, there is nothing to approve and the preview says so.

Above 200 records, the preview gives the count and the first records by reference, without boxes. Kad offers to narrow the selection.

After approval, the list stays in the preview and marks each record **Changed**, **Not changed** or **Left out**. A change cannot be undone. The **History** tab of each record shows it as made by Kad for you.

Kad refuses a change:

- When the request names no records, or names a filter and references together
- When it does not find the value or the person you name
- Above 5,000 records. Narrow the filter
- That would empty the account, the paying company, a required dimension, the category or the lifecycle

If the list changes between the preview and your approval, the preview fails and nothing is changed. This includes a record that is not in the list and that the change would now modify. Ask Kad for a new one. While another budget operation is running, the preview stays open: approve it again once that operation has finished. Assistants connected over MCP read only.

### Deleting a record { #deleting-a-record }

Kad deletes one record at a time: a task, a contact, a location, a document, a budget line (OPEX or CAPEX), a connection or an interface. Each deletion comes as a preview that you approve. A deletion cannot be undone.

The preview lists what goes with the record, such as comments, time entries, attachments, versions and links. It names only what you may read and counts the rest as other links. If the record changes between the preview and your approval, Kadratis refuses the deletion. Ask Kad again to get a new preview.

Only one deletion waits for approval at a time in a conversation. When you ask to delete several records, Kad prepares them one after the other.

Kad needs the level the screen asks for:

| Record | Level |
|---|---|
| Task | Tasks administrator |
| Contact | Contacts administrator |
| Location | Locations member |
| Document | Knowledge administrator, with the right to write in its library |
| Budget line | Budget administrator |
| Connection | Infrastructure member |
| [Utility](utilities.md) | Infrastructure administrator |
| Interface | Applications administrator |

When your data access is limited to some companies or cost centers, Kad deletes no contacts and no budget lines, as on the screens.

Kad refuses what the screens refuse:

- A task that a request names as its origin
- A budget line with amounts in a frozen column
- An interface with instances, unless you ask to delete them with it
- A document embedded in a record. It goes when its record is deleted.

Other records, such as applications, assets, contracts, projects, requests, incidents and technologies, are deleted on their screens. Kad says so and names the screen. Assistants connected over MCP read only.

### What Kad does not read { #what-plaid-does-not-read }

Kad does not read:

- The audit log (**Administration › Audit log**)
- AI agents

When a question touches one of these, Kad says that it cannot read it and names the screen that shows it, as your menus name it in the language of your profile. A search without a result tells Kad what it did not search, so the answer does not claim that the record is missing. The same goes for a field: the context of a record carries its main fields, and Kad reads the full record before saying that a field is empty. Assistants connected over MCP get the same answers.

## Artifacts and previews

Some answers come with extra material that does not fit naturally inside the chat thread. Kadratis calls these **artifacts**.

Common cases:

- A long block of text or markdown that Kad prepared for you
- A side-by-side **Before / After** diff of a record Kad wants to update
- A draft import or change set that requires your sign-off

Artifacts open in a side panel on the right of the workspace. The panel can be toggled by clicking the **Artifacts** tab button on the right edge of the screen.

The panel auto-opens when:

- A long preview arrives during a streaming response
- A pending preview needs your decision (these always pop the panel open, since you must act on them)

For pending change previews, the panel offers two buttons:

- **Approve**: confirms the change and lets Kad apply it
- **Reject**: cancels the change. Kad says the change was rejected and prepares nothing in its place. When your request asked for several changes, it goes on with the others.

When several previews are pending, **Approve all** and **Reject all** act on all of them at once.

A preview, and the message Kad writes after you approve or reject it, are in the language of your profile (of your browser when your profile sets none), with the field names and values the screens use. A budget line asked for with an amount comes as one preview: one approval creates the line, its budget version for the year and the amount.

When you ask for a change Kad cannot make, such as deleting a project or running the vulnerability matching again, it says so and names the screen where you can make it. It prepares no other change in its place.

Nothing that mutates Kadratis data is applied silently. The preview is the gate.

## Usage indicators

Above the composer, a small indicator shows how much of the included monthly volume remains:

- **Built-in usage**: when Kad is running on the Kadratis included model rather than one of your organization's own models, this shows how many messages remain in the current month and the date the quota resets. An administrator has confirmed that model beforehand (see [Kad Settings](ai-settings.md#confirming-the-kanap-included-model)). When the limit is reached, the composer is disabled and a helper text invites administrators to switch to a model of their own; see [AI models](ai-models.md).

People who can open **Administration > Kad** also see a thin bar under the composer, once the conversation has at least one exchange. **Volume processed** adds the input and output tokens of every message in this conversation. Each question resends the earlier messages, so the volume grows faster than the number of turns. **Context of the last request** is the input of the latest question. The bar also shows the input tokens and the output tokens of the conversation.

## Tips

- **Use prefixes for precision**: `@T-`, `@DOC-`, `@PRJ-`, `@REQ-`, `@INC-`, `@TEC-`, `@COMP-`, `@DEPT-`, `@SUP-`, `@CTCT-` map directly to native Kadratis references. They are the fastest way to point Kad at a specific record and they survive copy-paste because they look identical to what you see elsewhere in the application.
- **Contracts too**: `@CTR-` points Kad at a contract the same way, for example `@CTR-5`.
- **Start a new conversation per topic**: keeping unrelated questions in separate conversations makes the context window smaller, the answers faster, and the token bill lower. The conversation list is grouped by date so you can find them again easily.
- **Approve and reject deliberately**: previews are the only thing standing between Kad and your live data. Take the extra second to read the diff before clicking **Approve**.
- **Stop instead of waiting**: if Kad heads down the wrong path mid-stream, hit the **Stop** button rather than waiting for it to finish. You will save tokens, and your follow-up message can correct the course.
- **Drop images directly**: dragging a screenshot onto the composer is faster than the file picker, and pasting from the clipboard works too. Use it when describing a UI issue or asking Kad to read a chart.
