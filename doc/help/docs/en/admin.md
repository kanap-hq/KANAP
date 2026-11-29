# Administration

The Admin section provides access to user management, role configuration, billing, authentication settings, branding controls, and the audit log, which also records sign-ins and exports. These pages are typically restricted to administrators.

## Where to find it

Navigate to **Admin** from the main menu to access the administration hub.

**Permissions**: Different admin pages require different permissions:
- Companies, Departments, Suppliers, Accounts: `{resource}:reader` to view
- Users & Access: `users:reader` to view, `users:admin` to manage
- Roles: `users:admin` to view and edit
- Audit Log: Requires `organization:reader` and access to all data
- Data access: Requires `users:admin` and access to all data (see [Data access](data-access.md))
- Billing: Requires billing admin role
- Authentication: `organization:reader` to view; every action needs `organization:admin`, `users:admin` and access to all data (feature-flagged; requires SSO enabled). See [Authentication](authentication.md)
- Branding: `organization:reader` to view, `organization:admin` to change (tenant host only; accessible from sidebar)
- Sample data: Requires the Administrator role (cloud workspaces only; accessible from sidebar)

The Users right covers people and roles. Authentication, Branding and the Audit Log follow the Organization right: a role with `users:admin` and no Organization right neither sees them in the Admin menu nor opens them. Organization at Reader level alone is enough to show the Admin menu with these pages.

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
| **Roles** | Define role permissions | `users:admin` |
| **Audit Log** | Browse change history, sign-ins and exports | `organization:reader` |
| **Billing** | Plan and invoices | Billing admin |

Authentication, Branding and Sample data are available from the sidebar navigation but do not appear on the Admin hub landing page.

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
