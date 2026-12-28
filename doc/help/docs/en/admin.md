# Administration

The **Administration** module holds the pages that run your organization in Kadratis: the people and their roles, data access, the audit log, billing, sign-in and branding. Depending on your rights and your installation, it also holds the AI settings, the integrations and the installation pages. Each page has its own chapter in this manual, listed below in the order of the menu.

## Where to find it

- Module: **Administration**
- Route: `/admin` opens the first page of the menu you may open
- The menu shows only the pages you may open. When you may open none of them, the **Administration** module does not show
- **All settings** is the last entry of the menu, set apart below the other sections

**Permissions**:
- Users: `users:admin`
- Roles: `users:admin` to view and edit; `organization:reader` with access to all data to view
- Data access: `users:admin` and access to all data
- Audit log: `organization:reader` and access to all data
- Billing: `billing:reader` to view; every change needs `billing:admin` or the Administrator role
- Authentication: `organization:reader` to view; every action needs `organization:admin`, `users:admin` and access to all data
- Branding: `organization:reader` to view, `organization:admin` to change
- Sample data: the Administrator role
- AI models, Kad Settings and Usage & costs: `ai_settings:admin`
- Integrations: `ai_settings:admin` or `infrastructure:admin`
- Installation: on an on-premise installation, the Administrator role with access to all data; on the cloud service, the platform administrator, on the platform host
- All settings: every signed-in person

The Users right covers people and roles. Authentication, Branding and the Audit log follow the Organization right: a role with `users:admin` and no Organization right neither sees them in the **Administration** menu nor opens them. Organization at Reader level alone is enough to show the **Administration** menu with these pages. With access to all data, it also opens Roles, read-only.

**Cloud and on-premise**: Billing and Sample data exist on the cloud service only. The Installation section shows on an on-premise installation; on the cloud service, it is on the platform host.

---

## Users { #users-access }

Create, invite, disable and delete the people who use Kadratis, give them their roles, and import or export the user list. See [Users](users.md).

## Roles

Define what each role can do, module by module, and duplicate a built-in role to make your own. See [Roles](roles.md).

## Data access

Limit a person to the budget and the contracts of some companies or cost centers. See [Data access](data-access.md).

## Audit log

Browse the data changes, the sign-ins, the exports and the imports of your workspace, and export the log. The **Settings** value of the **Table** filter gathers the changes made on the settings pages. See [Audit log](audit-log.md).

## Billing

Follow your subscription, choose or change your plan, keep your invoicing information and download your invoices. See [Billing](billing.md).

## Authentication

Set up single sign-on with Microsoft Entra ID or your own OpenID Connect server, and follow the daily sync of the Microsoft directory. See [Authentication](authentication.md).

---

## Branding

Use **Administration → Branding** to apply your company identity in Kadratis.

- Route: `/admin/branding`
- Permission: `organization:reader` to view, `organization:admin` to change. A reader sees the same fields, greyed out, with no button
- Scope: tenant hosts only (not available on platform-admin host)

Branding lets you:
- Upload or remove your tenant logo
- Control whether the logo is shown in dark mode
- Show the workspace name in place of any logo (**Use the workspace name**)
- Set separate primary colors for light and dark mode
- Reset all branding back to default

For full step-by-step instructions, see: [Branding](branding.md)

---

## Sample data

Use **Administration → Sample data** to fill an empty workspace with Fromage & Co, a fictional cheese maker, and to erase the whole workspace afterwards.

- Route: `/admin/sample-data`
- Who: users with the Administrator role
- Scope: cloud workspaces only

For what the set contains, what the erase step removes and keeps, and the home banner, see: [Sample data](sample-data.md)

---

## Artificial intelligence

The **Artificial intelligence** section of the menu holds three pages, for AI settings administrators when the AI features are on in your workspace:

- [AI models](ai-models.md): the AI models your organization may use, their keys and their prices, and the default model
- [Kad Settings](ai-settings.md): the model Kad uses, the chat features, how long conversations are kept and the MCP keys
- [Usage & costs](ai-usage.md): the use and the cost of AI across the chat and the agents

## Integrations

Connect Kadratis to your GLPI service desk, your monitoring and your Netbox inventory. See [Integrations](integrations.md).

## Installation

The **Installation** section holds the pages of the installation itself, such as [Scheduled Tasks](scheduled-tasks.md). On an on-premise installation, the Administrator sets them here. On the cloud service, the platform administrator sets them on the platform host.

## All settings

Every settings page you can open, on one screen: your account, the settings of each module and the administration of your organization. See [All settings](all-settings.md).

---

## My account

Your own settings (profile, password, notifications, appearance, connected applications) are on the **My account** page of the user menu. See [My account](my-account.md).

---

## Tips

  - **Duplicate built-in roles**: Instead of creating roles from scratch, duplicate a built-in role and adjust permissions. This saves time and ensures you don't miss important resources.
  - **Use multi-role for flexibility**: Assign users multiple roles to combine permissions, for example a "Finance Reader" role plus a "Project Manager" role.
  - **Use SSO**: If you have Microsoft 365, connect Entra ID for easier user management and automatic profile sync. With your own OpenID Connect server, such as Keycloak, people sign in with their company account.
  - **Disable don't delete**: When someone leaves, disable their account to preserve audit history.
  - **Review permissions regularly**: Audit role permissions periodically to maintain least-privilege access.
