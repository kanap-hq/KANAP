# Roles

Define what each role can do across Kadratis.

## Where to find it

- Module: **Administration**
- Path: **Administration → Roles**
- Route: `/admin/roles`
- Permission: `users:admin`, to open the page and to change roles; `organization:reader` with access to all data, to open it read-only

## How Roles Work

Each role has permission levels for different resources:
- **None**: No access to this resource
- **Reader**: View only
- **Contributor**: View and edit existing items, add comments and attachments, but cannot create new top-level items. The role editor offers this level on most resources (not on Knowledge, AI settings, Kad chat, MCP access, Organization or IT landscape settings). Portfolio projects, incidents and AI agents use it today. On Portfolio costs, this level is called **Detailed reader**. On every other resource, changes need the Member level, so a Contributor there has Reader access.
- **Member**: View, create, and edit
- **Admin**: Full access including delete

## Permission Groups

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
| `portfolio_costs` | **Portfolio costs**: the cost of projects and requests (time, budget lines, entered costs), and the daily costs |

**Portfolio costs** gives the cost of projects and requests: their time, their budget lines and the costs entered by hand. Its levels:

- **Reader**: the **Costs** tab of projects and requests: the time by contract type, the budget lines with their share, the entered costs and the totals, and on a project its budget and the variance. No person and no daily cost.
- **Detailed reader**: the same tab, person by person with each daily cost, and the members each budget line covers. The daily costs are readable in the portfolio settings, on contributor profiles, in record history and in the Audit Log.
- **Member**: also sets the share of the budget lines, the members they cover and the entered costs, and freezes the budget of a project under way. Linking or unlinking a budget line from the **Costs** tab also needs a read of the budget, on a line within your data access.
- **Admin**: also freezes the budget of a project again, and sets the daily costs of contract types and contributors.

The right applies to the projects and requests you can already open. It names the budget lines with their share without any right on the budget; their supplier shows only to people who read the budget. Without it, the **Costs** tab is hidden and effort shows in days. **Reader** is a simplified view: with each person's days, readable on the **Effort** tab, its amounts let you work out a daily cost. To keep a person from reading any cost, give them no level on this right.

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

## Role Types

Roles are categorized by how they can be modified:

| Badge | Description |
|-------|-------------|
| **System** | Cannot be modified. Administrator has full access; Contact is for directory entries only. |
| **Built-in** | Pre-configured roles providing standard access patterns. Cannot be modified directly. Use **Duplicate** to create a customizable copy. |
| _(no badge)_ | Custom roles you create. Fully editable. |

## Built-in Roles

Kadratis ships with pre-configured roles organized by functional area:

**Budget**: Budget Administrator, Budget Member, Budget Reader
**Portfolio**: Portfolio Administrator, Portfolio Member, Portfolio Reader, **Business Contributor**
**IT Landscape**: IT Landscape Administrator, IT Landscape Member, IT Landscape Reader
**Master Data**: Master Data Administrator, Master Data Member, Master Data Reader
**Tasks**: Tasks Administrator, Tasks Member, Tasks Reader
**Portfolio costs**: Portfolio Costs Administrator, Portfolio Costs Member, Portfolio Costs Detailed Reader, Portfolio Costs Reader

No one receives a Portfolio costs role by default. The Administrator role has the Admin level on Portfolio costs.

### The Business Contributor Role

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

On the roadmap of the [planning](portfolio-planning.md) page, which also needs Portfolio planning, a Business Contributor sees the projects they do not take part in without their name. With the Reader level on Portfolio reports, every project is named there, as in the reports. The load of each person also needs Portfolio reports; without it, the roadmap shows the load of each team, whatever its size.

## The Contact Role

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

One exception: a person auto-created on their first sign-in with Microsoft or OpenID Connect also holds the Contact role. They can sign in, but they only reach the pending access page until you assign them a role. The grid shows them as **Pending access**.

## Managing Roles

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

## Creating a Custom Role

1. Click **New Role**
2. Enter a name and, if you wish, a description
3. Click **Create**
4. Set permission levels for each resource group. Each level is saved when you choose it.

**Tip**: Start by duplicating a built-in role that's close to what you need, then adjust permissions.

Every role change (creation, rename, permissions, deletion) is recorded in the [Audit Log](audit-log.md) with the person who made it and the values before and after.
