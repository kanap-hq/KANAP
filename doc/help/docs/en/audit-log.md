# Audit log

The Audit Log page keeps the history of data changes and of security events in your workspace. Use it to see who changed what and when, who signed in, who exported data, and who sent a link to a record.

## Where to find it

- Module: **Administration**
- Path: **Administration → Audit log**
- Route: `/admin/audit-logs`
- Permission: `organization:reader`, and access to all data. A person whose data access is limited does not see the Audit Log, whatever their roles.
- The log is read-only. You can browse it, filter it and export it, but you cannot edit or delete entries.

## What is recorded

**Data changes**: creations, updates, deletions and disabling of records, with the user, the time and the values before and after. Saving a record without changing anything writes no row. A document saved in Knowledge takes a new revision every time, so each save writes its row. A replaced password or secret writes its row, which says it was replaced. Its value is not written to the log. A save that changes only a list held with the record (a connection's protocols or servers, an interface's middleware applications, a document's contributors, classifications or relations) writes its row, which names the list that changed.

**Role changes**: creating, renaming and deleting a role, and every change to its permissions.

**Data access changes** (table **Data access**): the mode and the nodes of a person before and after, with the source **Screen** or **Import**. See [Data access](data-access.md#audit-log).

**Sign-in and session events** (table **Sign-in and session**):

| Event | Recorded when |
|-------|---------------|
| **Sign-in** | Someone signs in |
| **Failed sign-in** | A sign-in is refused. The **Reason** says why, for example wrong password, disabled account or no account with this address |
| **Sign-out** | Someone signs out |
| **Session renewal refused** | The session could not be renewed, for example because it expired |
| **Password reset requested** / **Password reset completed** | Someone asks for a reset link, then sets a new password with it. When the email with the link could not be sent, the **Reason** says so |
| **Password changed** / **Password change refused** | Someone changes their own password in **My account** → **Security**, or the change is refused on its current password. After five refusals within 15 minutes, the **Reason** says **Too many attempts** and the change is blocked for 15 minutes |
| **Single sign-on** / **Failed single sign-on** | A sign-in through Microsoft Entra ID or OpenID Connect succeeds or fails |
| **Account link confirmation requested** | A single sign-on found an existing account with the same email address and a confirmation link was sent to it. When the email could not be sent, the **Reason** says so |

**Exports** (table **Export**): every file Kadratis produces from your data: list and report exports in CSV or Excel, documents and PDF reports. The row says what was exported and by whom. Its details give the format, the parameters of the export (filters, search, sort, year and so on) and, for a file of rows, the number of rows written. A parameter Kadratis has no name for is listed under **Other parameters**, as it was sent. A column filter it cannot read in full is shown as sent, after the column's name. Exporting the audit log is recorded too.

**Imports** (table **Import**): every file loaded through an import: the lists, the budget file, users and data access. The row says which list was imported and by whom: the person, or Kad for that person when the import was approved in the AI chat. Its details give the file name and the number of rows created, updated and unchanged. Checking a file without loading it writes no row.

**Link sends** (table **Link send**): every link sent from a record with **Send link**. The row, with the action **Link sent**, names the record and the person who sent the link. Its details give **Recipients**: the number of people the email went to. The recipients' addresses and the message are not written to the log. A send that is refused writes no row.

Sign-in, session, export and link send rows also keep the **IP address** the request came from and the **browser** it used. Open the row to read them in the **IP address** and **Browser** rows of its table. Behind a reverse proxy, this is the person's own IP address, as long as the proxy passes it on (on-premise: see the [reverse proxy example](on-premise/installation.md#reverse-proxy-example-nginx)).

Passwords, sign-in links and tokens are never written to the log. When someone tries to sign in with an email address that has no account, the row shows **Unknown account** and does not keep the address they typed.

## How long entries are kept

Sign-in and session events are deleted after **365 days** by default; the installation sets this retention on its [Security](security.md) page. Data changes, role changes, exports, imports and link sends are kept with no time limit.

## What You Can Do

- Search across the table (its name as shown in your language, for example **Suppliers**), action, and actor (email/name)
- Filter by:
  - Date
  - Table. **Settings** gathers the changes made on the settings pages, which each page also lists under its **History** button (see [Record history](record-history.md#settings-pages)). Users, roles and data access keep their own values
  - Action
  - Source (`user`, `system`, `webhook`)
- Open any row to view full details:
  - Metadata chips (date, table, action, source, reason of a sign-in event, record, user). For an export or an import, the list replaces the table. The source also names an inventory, the technology catalog or the directory when the change came from one.
  - The record in the header: its business reference and its name (for example `SUP-25 Adobe` or `APP-12 Atlas`), or whichever of the two is known (for an integration connection, the system it connects to). A row that belongs to another record, such as a person's roles or a project's phase, names that record. When nothing is known, the header has no record line
  - A table of the fields: **Field**, **Before** and **After** for an update, **Field** and **Value** for any other entry. Field names appear in your language when known. Dates, yes/no values and people are shown in readable form. A linked record (a supplier, a source, a company) shows its reference and name when you can read its module, **Deleted record** when it no longer exists, and **Identifier** otherwise, with the value in a tooltip. Technical fields such as `id`, `tenant_id` and `updated_at` are left out
  - Settings read one line per value, the parts of the name joined by `›` (for example **Labels › Budget** for a budget column). An update shows only the values that changed. In a list such as the IT settings, an added or removed value shows a dash on the other side. A field that holds a list of entries (the CVE names of a technology, the costed lines of a column) shows one entry per line
  - Month amounts, allocations, owners and links of a record read as on the record's **History** tab: the record they belong to, then one line per change (for example **Budget**, 100.00 then 250.00, for a month of 2026). A linked record whose module you cannot read shows its kind without its name
  - **View raw data** shows the full JSON before and after
  - **Close** or `Escape` closes the details
- Export the log to a zipped CSV file or to Excel (see below)

## Columns

**Default columns**:
- **Date**: When the change or event occurred
- **Table**: Which kind of record was affected, by its name in the app (for example **Suppliers** or **Contract links**). The same names appear in the filter and in the details. Sign-in and session events show **Sign-in and session**, and an export shows what was exported (for example **Suppliers**)
- **Action**: The type of change or event (create, update, delete, disable, restore, sign-in, export, link sent and so on). **Restore** marks a budget column put back to its opening values from the Budget tab of a line
- **Source**: Who or what triggered the change (user, system, webhook)
- **User**: Name of the user who made the change, or their email address when they have no name. Shows "System" or "Webhook" for non-user sources, and "Unknown account" for a sign-in attempt on an unknown address.

**Additional columns** (via column chooser):
- **Record ID**: Identifier of the affected record
- **User ID**: UUID of the acting user
- **User Name**: Display name of the acting user
- **Source Ref**: Where the change came from, when a synchronization or an inventory made it (for example the Microsoft Entra directory), or the reason for a refused sign-in. The technical reference itself is in the export
- **Tenant ID**: The tenant this entry belongs to

## Pagination

- The grid uses explicit pagination with **100 rows per page**.
- Filters and search apply to the full dataset, not only the current page.

## Export

Click **Export** at the top of the page, then choose **CSV (zipped)** or **Excel (.xlsx)**, to download the log as a file. Your browser remembers the choice for the next export.

- The file holds the entries that match the filters, the search and the sort currently shown on screen. Clear the filters to export the whole log.
- **CSV (zipped)** holds every matching entry, whatever their number, newest first by default. The download is a ZIP archive with one CSV file. A large log takes longer: keep the page open until the file arrives.
- **Excel** holds at most **100,000 entries**. When more match, Kadratis tells you that the file stops there. Export the zipped CSV to get them all.
- You can start only a few exports per minute. If you click again too soon, Kadratis asks you to wait a minute.
- The export is recorded in the log, like any other export.

The CSV file always has the same format, whatever your language, so that a log collection tool can read it without setup:

- comma-separated, UTF-8 without a byte order mark;
- English column names: `date`, `action`, `table`, `record_id`, `user`, `source`, `source_ref`, `ip`, `user_agent`, `before`, `after`;
- English codes for actions and tables (for example `login_failed`), as stored;
- dates in ISO 8601, in UTC (for example `2026-10-09T14:32:05.000Z`);
- the `before` and `after` columns as compact JSON.

If Excel on your computer uses a semicolon as list separator (common with French or German regional settings), do not double-click the CSV file once extracted. Use **Data > From Text/CSV**, choose UTF-8 as the file origin and comma as the delimiter, or export in Excel instead.

The Excel file holds the same columns and the same values on one sheet, all as text: the dates keep their ISO 8601 form, with the time.

## Who can see what

The **Before** and **After** values hold the complete record as it was saved, including personal data such as names, email addresses and phone numbers. The detail screen and the exported file show the same values, and both need `organization:reader`: the Reader level of Organization shows the whole log, personal data included. Password hashes and multi-factor secrets are never written to the log. Treat an exported file like the log itself: store it with the same care.

## Understanding Source and Actor

- **Source = user**: change initiated by an authenticated user action. Sign-in, session and export events also use this source.
- **Source = webhook**: change initiated by an external webhook (for example billing sync events). The `source_ref` column of the export holds the reference of the upstream event.
- **Source = system**: internal platform process without a direct user actor.

If a user account is no longer resolvable in the current context, the User column may show a UUID fallback (`Unknown (xxxx...)`) instead of a name.
