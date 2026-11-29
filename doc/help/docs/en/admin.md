# Administration

The Admin section provides access to user management, role configuration, billing, authentication settings, branding controls, and the audit log, which also records sign-ins and exports. These pages are typically restricted to administrators.

## Where to find it

Navigate to **Admin** from the main menu to access the administration hub.

**Permissions**: Different admin pages require different permissions:
- Companies, Departments, Suppliers, Accounts: `{resource}:reader` to view
- Users & Access: `users:reader` to view, `users:admin` to manage
- Roles: `users:admin` to view and edit; `organization:reader` with access to all data to view
- Audit Log: Requires `organization:reader` and access to all data
- Data access: Requires `users:admin` and access to all data (see [Data access](data-access.md))
- Billing: Requires billing admin role
- Authentication: `organization:reader` to view; every action needs `organization:admin`, `users:admin` and access to all data (feature-flagged; requires SSO enabled). See [Authentication](#authentication)
- Branding: `organization:reader` to view, `organization:admin` to change (tenant host only; accessible from sidebar)
- Sample data: Requires the Administrator role (cloud workspaces only; accessible from sidebar)

The Users right covers people and roles. Authentication, Branding and the Audit Log follow the Organization right: a role with `users:admin` and no Organization right neither sees them in the Admin menu nor opens them. Organization at Reader level alone is enough to show the Admin menu with these pages. With access to all data, it also opens Roles, read-only.

---

## Admin Hub

The Admin landing page provides quick access to the main administrative functions:

| Card | Description | Required Permission |
|------|-------------|---------------------|
| **Companies** | Manage companies and year metrics | `companies:reader` |
| **Departments** | Manage departments and headcount | `departments:reader` |
| **Suppliers** | Manage suppliers and contacts | `suppliers:reader` |
| **Accounts** | Manage accounting codes | `accounts:reader` |
| **Users & Access** | Manage users and roles | `users:reader` |
| **Roles** | Define role permissions | `users:admin`, or `organization:reader` with access to all data |
| **Audit Log** | Browse change history, sign-ins and exports | `organization:reader` |
| **Billing** | Plan and invoices | Billing admin |

Authentication, Branding and Sample data are available from the sidebar navigation but do not appear on the Admin hub landing page.

---

## Audit Log

The Audit Log page keeps the history of data changes and of security events in your workspace. Use it to see who changed what and when, who signed in, and who exported data.

### Access

- Route: `/admin/audit-logs`
- Required permission: `organization:reader`, and access to all data. A person whose data access is limited does not see the Audit Log, whatever their roles.
- The log is read-only. You can browse it, filter it and export it, but you cannot edit or delete entries.

### What is recorded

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
| **Sign-in with Microsoft** / **Failed sign-in with Microsoft** | A sign-in through Microsoft Entra ID succeeds or fails |
| **Microsoft link confirmation requested** | A Microsoft sign-in found an existing account with the same email address and a confirmation link was sent to it. When the email could not be sent, the **Reason** says so |

**Exports** (table **Export**): every file Kadratis produces from your data: list and report exports in CSV or Excel, documents and PDF reports. The row says what was exported and by whom. Its details give the format, the parameters of the export (filters, search, sort, year and so on) and, for a file of rows, the number of rows written. Exporting the audit log is recorded too.

**Imports** (table **Import**): every file loaded through an import: the lists, the budget file, users and data access. The row says which list was imported and by whom: the person, or Kad for that person when the import was approved in the AI chat. Its details give the file name and the number of rows created, updated and unchanged. Checking a file without loading it writes no row.

Sign-in, session and export rows also keep the **IP address** the request came from and the **browser** it used. Open the row to read them in the **IP address** and **Browser** rows of its table. Behind a reverse proxy, this is the person's own IP address, as long as the proxy passes it on (on-premise: see the [reverse proxy example](on-premise/installation.md#reverse-proxy-example-nginx)).

Passwords, sign-in links and tokens are never written to the log. When someone tries to sign in with an email address that has no account, the row shows **Unknown account** and does not keep the address they typed.

### How long entries are kept

Sign-in and session events are deleted after **365 days**. Data changes, role changes and exports are kept with no time limit.

### What You Can Do

- Search across the table (its name as shown in your language, for example **Suppliers**), action, and actor (email/name)
- Filter by:
  - Date
  - Table
  - Action
  - Source (`user`, `system`, `webhook`)
- Open any row to view full details:
  - Metadata chips (date, table, action, source, reason or source reference, record, user)
  - The record in the header: its business reference and its name (for example `SUP-25 Adobe` or `APP-12 Atlas`), or whichever of the two is known (for an integration connection, the system it connects to). A row that belongs to another record, such as a person's roles or a project's phase, names that record. When nothing is known, the header has no record line
  - A table of the fields: **Field**, **Before** and **After** for an update, **Field** and **Value** for any other entry. Field names appear in your language when known. Dates, yes/no values and people are shown in readable form. A linked record (a supplier, a source, a company) shows its reference and name when you can read its module, **Deleted record** when it no longer exists, and **Identifier** otherwise, with the value in a tooltip. Technical fields such as `id`, `tenant_id` and `updated_at` are left out
  - Settings read one line per value, the parts of the name joined by `›` (for example **Labels › Budget** for a budget column). An update shows only the values that changed. In a list such as the IT settings, an added or removed value shows a dash on the other side
  - **View raw data** shows the full JSON before and after
  - **Close** or `Escape` closes the details
- Export the log to CSV or Excel (see below)

### Columns

**Default columns**:
- **Date**: When the change or event occurred
- **Table**: Which kind of record was affected, by its name in the app (for example **Suppliers** or **Contract links**). The same names appear in the filter and in the details. Sign-in and session events show **Sign-in and session**, and an export shows what was exported (for example **Suppliers**)
- **Action**: The type of change or event (create, update, delete, disable, restore, sign-in, export and so on). **Restore** marks a budget column put back to its opening values from the Budget tab of a line
- **Source**: Who or what triggered the change (user, system, webhook)
- **User**: Name of the user who made the change, or their email address when they have no name. Shows "System" or "Webhook" for non-user sources, and "Unknown account" for a sign-in attempt on an unknown address.

**Additional columns** (via column chooser):
- **Record ID**: Identifier of the affected record
- **User ID**: UUID of the acting user
- **User Name**: Display name of the acting user
- **Source Ref**: External reference for webhook-originated changes, or the reason for a refused sign-in
- **Tenant ID**: The tenant this entry belongs to

### Pagination

- The grid uses explicit pagination with **100 rows per page**.
- Filters and search apply to the full dataset, not only the current page.

### Export

Click **Export** at the top of the page, then choose **CSV** or **Excel (.xlsx)**, to download the log as a file. Your browser remembers the choice for the next export.

- The file holds the entries that match the filters, the search and the sort currently shown on screen. Clear the filters to export the whole log.
- A file holds at most **100,000 entries**, newest first by default. When the log is larger, Kadratis tells you that the file stops there. Narrow the filters (a date range, for example) and export again to get the rest.
- You can start only a few exports per minute. If you click again too soon, Kadratis asks you to wait a minute.
- The export is recorded in the log, like any other export.

The CSV file always has the same format, whatever your language, so that a log collection tool can read it without setup:

- comma-separated, UTF-8 without a byte order mark;
- English column names: `date`, `action`, `table`, `record_id`, `user`, `source`, `source_ref`, `ip`, `user_agent`, `before`, `after`;
- English codes for actions and tables (for example `login_failed`), as stored;
- dates in ISO 8601, in UTC (for example `2026-10-09T14:32:05.000Z`);
- the `before` and `after` columns as compact JSON.

If Excel on your computer uses a semicolon as list separator (common with French or German regional settings), do not double-click the CSV file. Use **Data > From Text/CSV**, choose UTF-8 as the file origin and comma as the delimiter, or export in Excel instead.

The Excel file holds the same columns and the same values on one sheet, all as text: the dates keep their ISO 8601 form, with the time.

### Who can see what

The **Before** and **After** values hold the complete record as it was saved, including personal data such as names, email addresses and phone numbers. The detail screen and the exported file show the same values, and both need `organization:reader`: the Reader level of Organization shows the whole log, personal data included. Password hashes and multi-factor secrets are never written to the log. Treat an exported file like the log itself: store it with the same care.

### Understanding Source and Actor

- **Source = user**: change initiated by an authenticated user action. Sign-in, session and export events also use this source.
- **Source = webhook**: change initiated by an external webhook (for example billing sync events). Use **Source Ref** to correlate upstream event IDs.
- **Source = system**: internal platform process without a direct user actor.

If a user account is no longer resolvable in the current context, the User column may show a UUID fallback (`Unknown (xxxx...)`) instead of a name.

---

## Users & Access

Manage who can access Kadratis and what they can do.

### The Users Grid

**Default columns**:
- **Last name** / **First name**: user's name
- **Email address**: login email address
- **Job title**: their role in the organization
- **Status**: a colored dot with the account state. See below.
- **Last sign-in**: when the person last signed in, or **Never**
- **Roles**: all roles assigned to the user
- **Account type**: **Local** for accounts that sign in with an email and password, **Microsoft Entra** for accounts that sign in with Microsoft
- **Company** / **Department**: user's organizational assignment

**Additional columns** (via column chooser):
- **Business phone** / **Mobile phone**: contact numbers
- **MFA enabled**: whether multi-factor authentication is active
- **Created**: when the user was created

Once someone's data access is limited, an **Access** column shows each person's access: **All data**, the names of their nodes, or **None**. See [Data access](data-access.md).

**Status values**:

| Status | Meaning |
|--------|---------|
| **Enabled** | The account can sign in and use Kadratis. |
| **Disabled** | The account is kept with all its history, but cannot sign in. |
| **Invited** | An invitation was sent and the person has not signed in yet. |
| **Pending access** | The person can sign in but has no role, so they cannot open anything. Assign a role to give them access. |
| **Contact** | A directory entry only. The person does not sign in. |

The grid defaults to showing **Enabled** users. Use the **Show** toggle to switch between **All**, **Enabled**, **Invited** and **Disabled**.

### User management actions

Toolbar actions:

| Action | Description | Permission |
|--------|-------------|------------|
| **New** | Create a new user | `users:admin` |
| **Import** | Bulk import users from a CSV file or an Excel workbook | `users:admin` |
| **Export** | Export the user list to CSV or Excel | `users:admin` |
| **Invite** | Send invitations to the selected users. See [Invitations](#invitations). | `users:admin` |
| **Disable** | Disable the selected users. They are signed out immediately. | `users:admin` |
| **Delete** | Remove selected users permanently. Your own account is kept: the confirmation says so before anything is deleted. To keep a user's history and block their access, disable them instead | `users:admin` |

`users:reader` is enough to open the page and read the list. Every action above, and the row actions below, require `users:admin`.

Row actions, from the menu at the end of each row:

| Action | Description |
|--------|-------------|
| **Edit** | Open the user for editing. Clicking the row does the same. |
| **Enable** / **Disable** | Switch the account on or off. Disabling signs the person out immediately. |
| **Send invite** | Email an invitation. See [Invitations](#invitations). Hidden for Microsoft Entra accounts. |
| **Send password reset** | Email a password reset link. Shown for enabled local accounts only. |
| **Unlink from Microsoft** | Make a Microsoft Entra account local, after a confirmation: it signs in with its password, or sets one with **Forgot password**. For an account linked to the wrong Microsoft account. Shown for Microsoft Entra accounts. |
| **Data access** | Open the user on the **Data access** tab. Shown to people with access to all data, on other people's rows. |
| **Delete** | Remove the user permanently. The records the user worked on stay, without the user. You cannot delete your own account. To block a person's access and keep the account, disable it instead. |

Without the Administrator role, you change no person who has more rights than you (an Administrator, or a module level above yours): their menu offers **View** and **Send password reset**, their user window opens read-only, and their row cannot be selected. In the roles of a user, a role above your own rights is greyed out unless the person already holds it.

With access to all data, the user window also has a **History** tab: the changes made to the person, their roles and their data access. See [Record history](record-history.md).

### Users CSV

**Export** downloads the user list as a CSV file or an Excel workbook. **Import** reads a file back. The import dialog also carries **Download template**: a file with the headers only.

The columns:

| Column | Content |
|---|---|
| `email` | Required. Rows are matched on it, so write the address as the workspace holds it |
| `first_name`, `last_name` | The person's name |
| `role` | The role to give. A new person without one gets the **Contact** role |
| `company_name` | The company, by name. Optional |
| `department_name` | The department, by name, in the company of the row. A row that changes the company clears the department, unless it names one |
| `status` | `contact`, `invited`, `enabled` or `disabled`. A new person without one gets `contact` |

Only `email` is required, and a column the file leaves out is never written. On a person the workspace already holds, an empty cell keeps the stored value, the role and the status included: a row without them changes no one's access. `-` clears the first name, the last name, the company and the department. `-` cannot clear the email, the role or the status: the row is refused. See [Empty cells and `-`](csv-files.md#empty-cells-and-clearing).

A role the file names and your workspace does not have is created by the load, with a default description. The check lists it and creates nothing, so a file you only check changes no role. A name that appears twice in the file is kept once, the first row winning. A name the page shows for a system or built-in role, in any of its languages, is refused for that row.

The file holds no date and no amount. An import sets no password: a new user signs in after an invitation or a password reset.

See [CSV and Excel files](csv-files.md) for the formats, the encoding, the separator and the two import steps.

### Creating a User

1. Click **New**
2. Fill in required fields:
   - **Email**: Login email address (must be unique)
3. Optional fields:
   - **First Name** / **Last Name**: User's name
   - **Job Title**: Their role in the organization
   - **Business Phone** / **Mobile Phone**: Contact numbers
   - **Roles**: Assign one or more roles (determines permissions)
   - **Company** / **Department**: Organizational assignment
   - **Enabled**: Whether the user can log in
4. Click **Save**, or **Save and invite** to send the invitation as well. See [Invitations](#invitations).

When you edit a user, the window has two tabs: **Identity**, with the fields above and the roles, and **Data access**, which limits the person to part of the budget and the contracts. One **Save** writes both. The **Data access** tab is shown to people with access to all data, on other people's accounts. See [Data access](data-access.md).

### Invitations

**Send invite**, **Invite** and **Save and invite** email the person an invitation, after a confirmation.

In a workspace without Microsoft sign-in, the invitation holds a link to set a password. The link is valid for 7 days; a new invitation sends a new link.

In a workspace where [Microsoft Entra ID](#microsoft-entra-id) is connected, the confirmation also asks how the person will sign in:

| Choice | The invitation |
|--------|----------------|
| **With Microsoft** (default) | Asks the person to open the workspace and choose **Sign in with Microsoft**. It holds no password link. Their first Microsoft sign-in links the account to their Microsoft identity and enables it. |
| **With a password** | Holds the link to set a password, valid for 7 days, as in a workspace without Microsoft sign-in. For people outside your directory, such as consultants. |

The account shows **Invited** until the person's first sign-in. A password reset link, sent by **Send password reset** or from the sign-in page, stays valid for 1 hour.

One way in is valid at a time: a **With Microsoft** invitation cancels the password links sent to the person earlier, the link of a password invitation and a password reset link alike. A cancelled link is refused, like an expired one.

### Multi-Role Assignment

Users can be assigned multiple roles. Their effective permissions are the combination of all assigned roles: if any role grants access to a resource, the user has that access.

Clearing every role does not delete the account. The user falls back to the **Contact** system role, keeps no access, and shows as **Pending access** in the grid. You cannot remove your own last role, so you cannot lock yourself out.

### Enabled and disabled users

Your subscription includes **unlimited users**. The **Enabled** switch controls who can sign in:
- **Enabled users**: Can log in and use Kadratis
- **Disabled users**: Keep their data but can no longer log in
- Toggle the **Enabled** switch when editing a user to control access

### Users managed by Microsoft Entra

Accounts with the account type **Microsoft Entra** are owned by your directory. Their profile is refreshed from Entra in two moments:

- **At every sign-in**, from the person's own Microsoft profile
- **Every night**, by the daily directory sync, if a Microsoft Entra administrator has approved it. See [Authentication](#authentication).

Both refresh the same fields: first name, last name, job title, business phone, mobile phone, and the department and company, matched by name against records that already exist in Kadratis. Empty values in the directory never clear what is stored in Kadratis.

People who are also contributors get their **Manager** from the directory as well, with the nightly sync. Kadratis matches the manager in Entra to their Kadratis account and writes it on the contributor profile, where the field becomes read-only. A manager who has no Kadratis account yet is picked up by a later sync. See [Contributors](portfolio-team-members.md).

When editing one of these users, the email, name, job title and phone fields are locked, with the note:

> This user is managed by Microsoft Entra ID. Directory fields cannot be edited here. Last synced from Microsoft Entra: {date}

You can still manage their roles, company, department and the Enabled switch.

A Microsoft Entra account cannot be sent an invitation or a password reset. A password it held before it was linked stays valid. **Unlink from Microsoft** in the row menu makes it a local account again.

If someone is removed from your directory, or their directory account is deactivated, the nightly sync disables their Kadratis account. They are signed out immediately and their data is kept.

### Just-in-time sign-in with Microsoft

When single sign-on is connected, a person who signs in with Microsoft for the first time gets a Kadratis account automatically. If an account with the same email address already exists, Kadratis e-mails a confirmation link to that address instead. The e-mail names the Microsoft account that asked for it, and another sign-in within 5 minutes sends no new link. The account is linked to the Microsoft identity once the person confirms from that link, within 1 hour, and keeps its password. An **Invited** account that has no password yet is linked at its first Microsoft sign-in without a confirmation link, and enabled. Another **Invited** account is enabled at its next Microsoft sign-in. An account already linked to another Microsoft identity keeps that link. Without an email service, an existing account cannot be linked this way.

A new account starts with the **Contact** system role and no permissions. The person sees a page saying:

> Your account has no access yet. Ask your administrator to grant you access.

Administrators receive an email when this happens. To give the person access, open **Admin > Users**, find them by their **Pending access** status, and assign a role.

---

## Roles

Define what each role can do across Kadratis.

### How Roles Work

Each role has permission levels for different resources:
- **None**: No access to this resource
- **Reader**: View only
- **Contributor**: View and edit existing items, add comments and attachments, but cannot create new top-level items. The role editor offers this level on most resources (not on Knowledge, AI settings, Kad chat, MCP access, Organization or IT landscape settings). Portfolio projects, incidents and AI agents use it today. On every other resource, changes need the Member level, so a Contributor there has Reader access.
- **Member**: View, create, and edit
- **Admin**: Full access including delete

### Permission Groups

Resources are organized into groups for easier management:

**Budget & Finance**
| Resource | What it controls |
|----------|------------------|
| `budget` | Budget lines, OPEX and CAPEX |
| `budget_ops` | **Budget settings and operations**, including the currency settings |
| `contracts` | Vendor contracts |
| `analytics` | Analytics dimensions |
| `reporting` | Reports access |

The Budget resource covers OPEX and CAPEX lines alike. A role that once had separate OPEX and CAPEX levels keeps the higher of the two on Budget.

The names of the supplier, companies and departments carried by a budget line you can read stay readable, even when your role cannot open those lists.

**Portfolio Management**
| Resource | What it controls |
|----------|------------------|
| `portfolio_requests` | Portfolio requests |
| `portfolio_projects` | Portfolio projects |
| `portfolio_planning` | Portfolio planning |
| `portfolio_reports` | Portfolio reports |
| `portfolio_settings` | Portfolio settings |

**IT Landscape**
| Resource | What it controls |
|----------|------------------|
| `applications` | Applications |
| `infrastructure` | Servers and infrastructure |
| `locations` | Location master data |
| `settings` | **IT landscape settings** only. Reader or Admin |

**Master Data**
| Resource | What it controls |
|----------|------------------|
| `companies` | Company master data |
| `departments` | Department master data |
| `cost_centers` | Cost centers and their groups |
| `working_day_profiles` | Working-day calendars, for lines priced per day |
| `suppliers` | Supplier master data |
| `contacts` | Contact directory |
| `accounts` | Chart of accounts |
| `business_processes` | Business process catalog |

**Tasks**
| Resource | What it controls |
|----------|------------------|
| `tasks` | Task management |

**Knowledge**
| Resource | What it controls |
|----------|------------------|
| `knowledge` | Knowledge base articles |

The Knowledge resource supports Reader, Member, and Admin levels (Contributor is not available for this resource).

**Administration**
| Resource | What it controls |
|----------|------------------|
| `users` | User and role management |
| `organization` | **Organization**: Authentication, Branding and the Audit Log. Reader or Admin |
| `billing` | Billing and subscription |

Organization and IT landscape settings have two levels, Reader and Admin. A role that held Member on IT landscape settings shows Reader, with the same access as before.

### Role Types

Roles are categorized by how they can be modified:

| Badge | Description |
|-------|-------------|
| **System** | Cannot be modified. Administrator has full access; Contact is for directory entries only. |
| **Built-in** | Pre-configured roles providing standard access patterns. Cannot be modified directly. Use **Duplicate** to create a customizable copy. |
| _(no badge)_ | Custom roles you create. Fully editable. |

### Built-in Roles

Kadratis ships with pre-configured roles organized by functional area:

**Budget**: Budget Administrator, Budget Member, Budget Reader
**Portfolio**: Portfolio Administrator, Portfolio Member, Portfolio Reader, **Business Contributor**
**IT Landscape**: IT Landscape Administrator, IT Landscape Member, IT Landscape Reader
**Master Data**: Master Data Administrator, Master Data Member, Master Data Reader
**Tasks**: Tasks Administrator, Tasks Member, Tasks Reader

#### The Business Contributor Role

The **Business Contributor** role is designed for business stakeholders who participate in the portfolio process without full project management privileges. A Business Contributor can:

- **Submit and manage portfolio requests** (full member access to requests)
- **Edit existing projects**: update fields, add comments, upload attachments, manage phases, milestones, dependencies, and time entries
- **Create and work on project tasks**: add tasks to projects, log time, and post comments
- **View users, companies, departments, and contacts** for dropdown selections

A Business Contributor **cannot**:
- Create new projects (requires Member level on portfolio projects)
- Convert requests into projects (requires Member level)
- Import and export (requires Admin level)

This role bridges the gap between read-only access (Reader) and full project management (Member), letting business users actively contribute without the ability to create new projects.

### The Contact Role

The **Contact** role is a special system role for users who appear in dropdown lists but don't need to log in. Common uses:

- Requestors or sponsors who only need to be referenced, not active users
- External stakeholders listed for tracking purposes
- Placeholder entries for organizational structure

**Contact users:**
- Cannot log in to Kadratis
- Do not count in the enabled-user total
- Do not receive email notifications (even if assigned to projects/tasks)
- Can be selected in user dropdowns (e.g., as project sponsor)

If someone with the Contact role needs to actively use Kadratis, change their role to a regular role (e.g., Viewer, Member) and invite them.

One exception: a person auto-created on their first Microsoft sign-in also holds the Contact role. They can sign in, but they only reach the pending access page until you assign them a role. The grid shows them as **Pending access**.

### Managing Roles

The Roles page has a two-panel layout:
- **Left panel**: List of all roles with badges indicating type, and a user count for each role
- **Right panel**: Details and permissions for the selected role

**Actions**:
- **New Role**: Create a custom role from scratch. The window asks for its name and an optional description. A new or renamed role cannot take the name of another role, nor a name the page shows for a system or built-in role, in any of its languages.
- **Duplicate**: Copy an existing role (including built-in roles) as a starting point. The window asks for the name of the copy. Not available for System roles, nor, without the Administrator role, for a role above your own rights.
- **Delete**: Remove a custom role. A role given to users cannot be deleted: give them another role first. The window says so before any confirmation.
- **History**: The changes made to the role, right by right. Shown to people with access to all data. See [Record history](record-history.md).

Changes are saved as you make them: a right when you choose its level, the name and the description when you leave the field. The status next to the actions says when the change is saved. A refused change shows its reason under its field.

Without the Administrator role, a level above your own rights is greyed out unless the role already gives it. You cannot lower the Users right of a role you hold when no other role of yours gives you the administration of users: ask another administrator.

Contacts offers no None level while Suppliers is at Contributor or above, since the contacts of the suppliers come with them.

A person who reads the organization, with access to all data, opens the page read-only: the roles, the number of people in each and their rights, with no action.

An administrator of users, or a reader of the organization, with access to all data can also ask [Kad](ai-assistant.md#tool-calls) about the roles, their user counts and their rights. Changes stay on this page.

### Creating a Custom Role

1. Click **New Role**
2. Enter a name and, if you wish, a description
3. Click **Create**
4. Set permission levels for each resource group. Each level is saved when you choose it.

**Tip**: Start by duplicating a built-in role that's close to what you need, then adjust permissions.

Every role change (creation, rename, permissions, deletion) is recorded in the [Audit Log](#audit-log) with the person who made it and the values before and after.

---

## Billing

Manage your subscription, your invoicing information and your invoices.

### Subscription Overview

The top of the page sums up your subscription in two lines:
- The plan, the billing frequency and the amount, for example "Kadratis Cloud · Annual · €2,490.00 / year". The subscription includes unlimited users, billed monthly or annually.
- The status (Active, Trialing, Past due, Canceled, etc.), the renewal date and the payment method, for example "Active · renews 7 Oct 2027 · Visa •••• 4242".

Without a running subscription (a trial, an expired trial or an ended subscription), only the status is shown. During a trial, it comes with the trial end date and the number of days remaining.

During a trial, a pill in the top bar also shows the days left, for example "Trial: 9 days". For billing administrators it opens this page. Hover over it to see the trial end date. Once the trial has expired, a banner takes its place.

When a trial ends without a subscription, the workspace stays readable for 30 days. It is then deleted with all its data. Subscribing before that date keeps the workspace as it is.

On the cloud service, the person who started the trial receives a few e-mails from Kadratis during the trial, and a thank-you when the workspace subscribes. Each trial e-mail ends with a link that stops the next ones in one click. The thank-you is sent in any case.

When a switch to monthly billing is planned, a third line shows it, for example "Switches to monthly on 7 Oct 2027." Click **Keep annual** on that line to cancel the switch.

Once the subscription is cancelled in the Stripe customer portal, the second line shows its end date in place of the renewal date, for example "Active · ends 7 Oct 2027". Click **Don't cancel** on that line to open the portal and take the cancellation back. Requires billing admin. While the cancellation is set, **Change plan** is greyed: take the cancellation back first.

### Actions

- **Choose plan** / **Change plan**: Open the plan dialog to subscribe or switch between monthly and annual billing. Requires billing admin.
- **Manage payment**: Open the Stripe customer portal to update the payment method, cancel, or make other changes. Only available once you have subscribed.

Without a running subscription (expired trial, ended subscription), the plan selection dialog opens automatically when you visit the Billing page.

### Unpaid invoice

When the latest invoice is not paid, a line under the status says so:
- Card: "Payment refused on 10 Nov 2026: insufficient funds."
- Bank transfer: "Invoice KAN-0041 of €2,490.00 was due on 3 Nov 2026."

A second line gives the date access becomes limited, at the latest 14 days after the invoice (14 days after its due date for a bank transfer), or since when it is limited. Until that date the workspace stays usable, and a banner at the top of every page shows the date; billing administrators also see the amount due. Once access is limited, billing administrators are taken to this page.

To pay, click **Update card and pay**: the Stripe customer portal opens to update the card, and on your return the invoice is charged on the new card at once. If the card has not changed, **Open invoice** pays it with the same card on the invoice page. For a bank transfer, **Pay invoice** opens the invoice with the bank details; for an invoice Stripe has stopped retrying, it opens the invoice page to pay by card. Requires billing admin.

**Change plan** stays greyed until the invoice is paid.

### Subscribing

To subscribe, the invoicing information must be complete: company, email, address, country and, in the European Union, the VAT number (see [Invoicing Information](#invoicing-information)). If something is missing, the **Choose a plan** dialog lists the missing fields and the pay buttons stay disabled. Click **Complete invoicing information** to close the dialog and go to the first missing field. Once the details are saved, the pay buttons become available.

Tick **I accept the general terms of sale** before you pay. You also tick it each time you change plan.

You can pay in two ways:
- **Pay by card**: for monthly or annual billing. Stripe's payment page opens. The card is charged each time an invoice is issued.
- **Pay by bank transfer**: for annual billing only. Kadratis issues the invoice and opens it. The invoice is payable within 30 days.

No VAT is charged. Each invoice states "TVA non applicable, art. 293 B du CGI".

### Changing plan

Open **Change plan**, pick the billing interval and confirm with **Change plan (card)** or **Change plan (bank transfer)**.

- **Monthly to annual**: the change applies at once. A new annual period starts today, the unused part of the current month is credited, and the difference is invoiced. With a card, it is charged right away. If your bank asks you to confirm the payment, the payment page opens and the plan changes once the invoice is paid. With a bank transfer, the invoice is payable within 30 days.
- **Annual to monthly**: the change applies at the end of the annual period. Until then, the page shows "Switches to monthly on" followed by the date. Click **Keep annual** to stay on annual billing.

Moving from bank transfer to card requires a saved card. If you have none, a Stripe page asks you to add one, then the plan dialog reopens so you can confirm the change.

Changing the plan of a running card subscription does not require complete invoicing information. A change paid by bank transfer does.

### Invoicing Information

These details appear on your invoices. Kadratis copies them to your Stripe customer record when you subscribe and each time a field is saved.

The section holds the company, email, recipient name, phone, address (line 1, line 2, postal code, city, state/province), country and VAT number.

Each field is saved on its own, with no save button. A text field is saved when you leave it or press Enter, and the country as soon as you pick it. "Saving..." and then "Saved" appear next to the section title. To remove a value, clear the field and leave it.

The **Country** field is a searchable list. A country entered as free text in an earlier version shows empty until you pick a country from the list.

Required fields are marked with an asterisk:
- **Company**
- **Email**
- **Address line 1**, **Postal code** and **City**
- **Country**
- **VAT number**, when the country is in the European Union

You can leave the details incomplete and finish them later. While something is missing, a line under the fields lists it, for example "Required before subscribing: email, city." The details must be complete before you can subscribe.

Earlier versions of Kadratis had a separate customer information card. If you filled it in, its values appear in the matching empty invoicing fields, and they are saved as invoicing information the next time you change a field.

For a country in the European Union, the VAT number is sent to Stripe and printed on your invoices. If Stripe does not accept it, Kadratis shows "The VAT number was not accepted. Check it in the invoicing information." Correct the number and try again.

### Invoice History

Your invoices are listed in a table below the invoicing information:
- Invoice number and date
- Amount
- Status (Draft, Open, Paid, Void, Uncollectible)
- **View**: Open the invoice in Stripe's hosted viewer
- **Download**: Download the invoice PDF

The five most recent invoices are shown first. Click **Show all** to see the others.

Each invoice is also sent by email to the invoicing email address. The PDF is in A4 format. Its language follows the country of the invoicing address: French for France and Monaco, German for Germany and Austria, Spanish for Spain, English for other countries. For a French company, the invoice also shows its SIREN, taken from the VAT number.

---

## Authentication

Configure single sign-on (SSO) for your organization. This page is only available when the SSO feature is enabled and is not accessible from the platform-admin host.

Organization at Reader or Admin level shows the connection and the sync results, with no action. The actions change the accounts of the whole workspace, or lead to a sync that does: a connection to another directory, then the sync, disables the linked accounts that directory does not know. **Connect**, **Reconnect**, **Test sign-in**, **Grant access in Microsoft Entra**, **Sync now** and **Disconnect** need Organization at Admin level, `users:admin` and access to all data.

### Microsoft Entra ID

Connect Kadratis to your Microsoft Entra ID tenant for SSO:

1. Click **Connect**
2. Sign in with a Microsoft admin account
3. Grant the requested permissions
4. Users can now sign in with their Microsoft accounts

### SSO status

- **Connected**: shows your Entra tenant ID
- **Not connected**: local authentication only

### Actions

| Action | Description |
|--------|-------------|
| **Connect** | Start the Microsoft Entra setup flow |
| **Reconnect** | Re-run the setup flow (shown when already connected) |
| **Test sign-in** | Test SSO login with your Microsoft account |
| **Disconnect** | Remove the connection. Every Microsoft Entra account becomes a local account. See [Disconnecting](#disconnecting) |

While the workspace is not connected, **Sign in with Microsoft** on the sign-in page is greyed out, with **Sign-in with Microsoft is not set up for this workspace.** on hover. An installation without Microsoft sign-in shows no such button.

### Disconnecting

**Disconnect** opens a confirmation with two numbers: the accounts that keep their password, and the accounts that have none and will set one with **Forgot password** on the sign-in page. No email is sent to them. On an installation without email, the second line says that an administrator sets their password, as described in [Password Reset](on-premise/operations.md#password-reset). If your own account has no password, the confirmation asks you for one (at least 8 characters).

After the disconnect, every account linked to Microsoft is a local account: it keeps the password it has, and its history records the change. Sessions already open stay open. The daily directory sync stops and leaves these accounts alone. If you connect again later, existing accounts are linked again as described in [Just-in-time sign-in with Microsoft](#just-in-time-sign-in-with-microsoft).

### Daily directory sync

This block appears below the Entra card once single sign-on is connected. Every night at 03:00 server time, Kadratis refreshes names, titles, phones, departments and companies from Microsoft Entra, refreshes the manager of the people who are contributors, and disables accounts that were removed or deactivated in the directory. The workspace's last active administrator stays active, even when the directory removed or deactivated them: their account becomes a local account, and they get access back with **Forgot password** on the sign-in page.

Departments and companies are matched by name against records that already exist in Kadratis. Nothing is created automatically. Empty values in the directory never clear what is already stored in Kadratis.

The sync needs a one-time approval by a Microsoft Entra administrator. Until it is granted, the block shows **Not authorized yet. A Microsoft Entra administrator must grant Kadratis permission to read directory users.**

| State or action | What it means |
|-----------------|---------------|
| **Not authorized yet...** | No Microsoft Entra administrator has approved the sync, or the required permission is missing from the app registration. |
| **Grant access in Microsoft Entra** | Sends you to Microsoft's approval page. Shown while the sync is not authorized. You return with **Access granted. The first sync is running.** |
| **Last synced {date}: N accounts refreshed, N disabled.** | Result of the last successful run. |
| **Account kept active (last administrator): {name}** | The directory removed or deactivated this person. Their account stays active because they are the workspace's last active administrator, and becomes a local account: **Forgot password** on the sign-in page sends them a link to set a password. The next syncs leave this account alone. |
| **The last sync failed: {message}** | The last run did not complete. The message comes from Microsoft. |
| **Sync now** | Runs the sync immediately instead of waiting for tonight. Reports **Sync complete: N accounts refreshed, N disabled.** |
| **A sync is already running.** | Another sync of the workspace is in progress (the nightly one, or one started by another administrator). **Sync now** does nothing; try again once it has finished. |

Setup steps for the Entra app registration are in [Microsoft Entra SSO](on-premise/sso-entra.md).

### Sign-in limits

Kadratis limits repeated sign-in requests:

- **Password sign-in**: 60 requests per minute from the same IP address. After 5 failed attempts on one account from the same IP address within 15 minutes, that account cannot sign in from that address for 15 minutes. The same account can still sign in from another address, and other accounts from the same address. A successful sign-in resets the count.
- **Microsoft sign-in**: 60 requests per minute from the same IP address.

The limits per address are high because the staff of one organization often reach Kadratis from the same outbound address. Once a limit per address is reached, the person waits a minute and tries again. Behind a reverse proxy, Kadratis counts each person's own IP address, as long as the proxy passes it on.

Sign-ins and failed sign-ins appear in the [Audit Log](#audit-log). When 5 failed attempts block an account from an address, one failed sign-in with the reason **Too many sign-in attempts** is recorded. Resetting the password with **Forgot password** lifts the block at once. The attempts refused during the 15 minutes that follow are not recorded, nor are requests stopped by a limit per address.

---

## Branding

Use **Admin > Branding** to apply your company identity in Kadratis.

- Route: `/admin/branding`
- Permission: `organization:reader` to view, `organization:admin` to change. A reader sees the same fields, greyed out, with no button
- Scope: tenant hosts only (not available on platform-admin host)

Branding lets you:
- Upload or remove your tenant logo
- Control whether the logo is shown in dark mode
- Set separate primary colors for light and dark mode
- Reset all branding back to default

For full step-by-step instructions, see: [Branding](branding.md)

---

## Sample data

Use **Admin › Sample data** to fill an empty workspace with Fromage & Co, a fictional cheese maker, and to erase the whole workspace afterwards.

- Route: `/admin/sample-data`
- Who: users with the Administrator role
- Scope: cloud workspaces only

For what the set contains, what the erase step removes and keeps, and the home banner, see: [Sample data](sample-data.md)

---

## Settings

The Settings page lets you manage your personal profile and notification preferences. Access it from the user menu (top-right avatar) or navigate to `/settings`.

The page has these tabs, each with its own URL:
- `/settings/profile` (default): Profile tab
- `/settings/notifications`: Notifications tab
- `/settings/appearance`: Appearance tab
- `/settings/connected-apps`: Connected apps tab, shown when the MCP API is offered (see [Connected apps](connected-apps.md))
- `/settings/about`: About tab

### Profile

Edit your personal information:
- **First Name** / **Last Name**
- **Job Title**
- **Business Phone** / **Mobile Phone**

If your organization uses Microsoft Entra ID (SSO), some fields may be synced from Entra and cannot be edited in Kadratis.

When your account has neither a first nor a last name, a small window asks for them after you sign in. **Later** hides it in this browser. You can change both here at any time.

### Notifications

Control which email notifications you receive.

**Master toggle**: Turn all email notifications on or off with the **Email Notifications** switch at the top.

**Workspace categories** (each with its own enable/disable toggle):

| Workspace | Notification categories |
|-----------|------------------------|
| **Portfolio** | Status changes, when added to a team, team changes on items you lead, comments |
| **Tasks** | Assignment (as assignee, requestor, or viewer), status changes, comments |
| **Budget** | Expiration warnings, status changes, comments |
| **Technologies** | Critical or high vulnerabilities found on technologies you own for IT. Shown when vulnerabilities are followed |

**Expiration warnings** email the owners of a contract, an OPEX line or a CAPEX line 30, 14, 7 and 1 day(s) before its dates: a contract's next cancellation deadline, a contract's end when it will not renew (the end of its term, or its end of validity when that comes first), an OPEX or CAPEX line's end of validity. A contract that renews tacitly is not warned about the end of each term. Only owners who switched on Budget notifications and **Expiration warnings** receive them. The check runs every day at 08:00 UTC. Each reminder is sent once per day to each recipient, even if the check runs again that day, for example after a restart.

**Technology notifications** email the IT owners of a technology about its new critical or high vulnerabilities, after the check that finds them. See [Vulnerabilities](vulnerabilities.md#email-notifications) for what is announced.

**Weekly Review Email**: Receive a periodic summary of your activity and upcoming items. Configure:
- **Day of the week** (e.g., Monday)
- **Time** (hour in your timezone)
- **Timezone**

Use the **Preview email** button to send yourself a test email and verify the format. A week with nothing to report sends no email, and the preview says so.

All changes are saved automatically as you toggle switches or change selections.

### About Kadratis

Open **About Kadratis** from the user menu, below **Logout**. The menu entry also shows the version. The **About** tab of this page shows the same content:

- The version and the deployment (cloud or on-premise)
- On the cloud service, during a trial, the days left, with a **Choose a plan** link for billing administrators
- During a trial, the path chosen at the first opening, with **Change**, and **Show the first steps** when the first steps tile is hidden. See [My Dashboard](my-dashboard.md#trial-first-steps)
- Links to the release notes of this version, the documentation, kadratis.com and the source code (AGPL-3.0 license)
- On-premise, a link to the upgrade guide

**Support** lists where to get help:

- On the cloud service, email support is included. The support address opens an email that already holds the version, the workspace, the deployment and your browser. **Copy the details for support** copies the same details, to paste into a message.
- On-premise, if you have a support contract, write to the same address, with the same prefilled email and copy button. Otherwise, ask your question in GitHub Discussions or report a problem in GitHub Issues. A last link leads to the support offer.

---

## Tips

  - **Duplicate built-in roles**: Instead of creating roles from scratch, duplicate a built-in role and adjust permissions. This saves time and ensures you don't miss important resources.
  - **Use multi-role for flexibility**: Assign users multiple roles to combine permissions, for example a "Finance Reader" role plus a "Project Manager" role.
  - **Use SSO**: If you have Microsoft 365, connect Entra ID for easier user management and automatic profile sync.
  - **Disable don't delete**: When someone leaves, disable their account to preserve audit history.
  - **Review permissions regularly**: Audit role permissions periodically to maintain least-privilege access.
