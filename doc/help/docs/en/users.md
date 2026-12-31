# Users

Manage who can access Kadratis and what they can do.

## Where to find it

- Module: **Administration**
- Path: **Administration → Users**
- Route: `/admin/users`
- Permission: `users:admin`, to open the page and to change people

## The Users Grid

**Default columns**:
- **Last name** / **First name**: user's name
- **Email address**: login email address
- **Job title**: their role in the organization
- **Status**: a colored dot with the account state. See below.
- **Last sign-in**: when the person last signed in, or **Never**
- **Roles**: all roles assigned to the user
- **Account type**: **Local** for accounts that sign in with an email and password, **Microsoft Entra** for accounts that sign in with Microsoft, **OpenID Connect** for accounts that sign in with your own server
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

## User management actions

Toolbar actions:

| Action | Description | Permission |
|--------|-------------|------------|
| **New** | Create a new user | `users:admin` |
| **Import** | Bulk import users from a CSV file or an Excel workbook | `users:admin` |
| **Export** | Export the user list to CSV or Excel | `users:admin` |
| **Invite** | Send invitations to the selected users. See [Invitations](#invitations). | `users:admin` |
| **Disable** | Disable the selected users. They are signed out immediately. | `users:admin` |
| **Delete** | Remove selected users permanently. Your own account is kept: the confirmation says so before anything is deleted. To keep a user's history and block their access, disable them instead | `users:admin` |

The page opens with `users:admin`, which also gives every action above and the row actions below.

Row actions, from the menu at the end of each row:

| Action | Description |
|--------|-------------|
| **Edit** | Open the user for editing. Clicking the row does the same. |
| **Enable** / **Disable** | Switch the account on or off. Disabling signs the person out immediately. |
| **Send invite** | Email an invitation. See [Invitations](#invitations). Hidden for accounts linked to Microsoft or OpenID Connect. |
| **Send password reset** | Email a password reset link. Shown for enabled local accounts only. |
| **Unlink from Microsoft** | Make a Microsoft Entra account local, after a confirmation: it signs in with its password, or sets one with **Forgot password**. For an account linked to the wrong Microsoft account. Shown for Microsoft Entra accounts. |
| **Unlink from single sign-on** | The same for an account linked to OpenID Connect. |
| **Data access** | Open the user on the **Data access** tab. Shown to people with access to all data, on other people's rows. |
| **Delete** | Remove the user permanently. The records the user worked on stay, without the user. You cannot delete your own account. To block a person's access and keep the account, disable it instead. |

Without the Administrator role, you change no person who has more rights than you (an Administrator, or a module level above yours): their menu offers **View** and **Send password reset**, their user window opens read-only, and their row cannot be selected. In the roles of a user, a role above your own rights is greyed out unless the person already holds it.

With access to all data, the user window also has a **History** tab: the changes made to the person, their roles and their data access. See [Record history](record-history.md).

## Users CSV

**Export** downloads the user list as a CSV file or an Excel workbook. **Import** reads a file back. The import dialog also carries **Download template**: a file with the headers only.

The columns:

| Column | Content |
|---|---|
| `email` | Required. Matching ignores upper and lower case. If several people share the address, the row is refused. |
| `first_name`, `last_name` | The person's name |
| `role` | The role to give. A new person without one gets the **Contact** role. On a person who has a role, it replaces the main role: the former one and its rights go, the additional roles stay. **Contact** takes every role away |
| `company_name` | The company, by name. Optional |
| `department_name` | The department, by name, in the company of the row. A row that changes the company clears the department, unless it names one |
| `status` | `contact`, `invited`, `enabled` or `disabled`. A new person without one gets `contact` |

Only `email` is required, and a column the file leaves out is never written. On a person the workspace already holds, an empty cell keeps the stored value, the role and the status included: a row without them changes no one's access. `-` clears the first name, the last name, the company and the department. `-` cannot clear the email, the role or the status: the row is refused. See [Empty cells and `-`](csv-files.md#empty-cells-and-clearing).

When your workspace signs in with Microsoft Entra ID, the directory writes the names of its accounts. A row that gives one of them another first or last name is refused, and the file loads nothing until you correct it. A row that keeps the names applies the rest.

A role the file names and your workspace does not have is created by the load, with a default description. The check lists it and creates nothing, so a file you only check changes no role. A name that appears twice in the file is kept once, the first row winning. Write a system or built-in role by the name the page shows, in any of its languages: `IT Landscape Reader` and `Lecteur Cartographie` name the same role. If your workspace no longer has that built-in role, the row is refused.

The file holds no date and no amount. An import sets no password: a new user signs in after an invitation or a password reset.

See [CSV and Excel files](csv-files.md) for the formats, the encoding, the separator and the two import steps.

## Creating a User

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

## Invitations

**Send invite**, **Invite** and **Save and invite** email the person an invitation, after a confirmation.

One person can send up to 500 invitations an hour. In the cloud, a workspace can send up to 1,000. When the limit is reached, **Invite** says how many people were invited and names the others. They stay selected: click **Invite** again an hour later.

In a workspace without single sign-on, the invitation holds a link to set a password. The link is valid for 7 days by default; a new invitation sends a new link.

In a workspace where [Microsoft Entra ID](authentication.md#microsoft-entra-id) is connected, or [OpenID Connect](authentication.md#openid-connect) turned on, the confirmation also asks how the person will sign in:

| Choice | The invitation |
|--------|----------------|
| **With Microsoft** (default) | Asks the person to open the workspace and choose **Sign in with Microsoft**. It holds no password link. Their first Microsoft sign-in links the account to their Microsoft identity and enables it. |
| **With Keycloak** (default, with the name given to your OpenID Connect server) | The same with your own server: the person chooses its button on the sign-in page. |
| **With a password** | Holds the link to set a password, valid for 7 days by default, as in a workspace without single sign-on. For people outside your directory, such as consultants. |

The account shows **Invited** until the person's first sign-in. So does an account created as **Enabled**, when the person is invited to use single sign-on, has no password and never signed in. A password reset link, sent by **Send password reset** or from the sign-in page, stays valid for 1 hour by default. The installation sets both durations on its [Security](security.md) page. Changing the person's email address cancels the links sent to the former one: send a new link to the new address.

One way in is valid at a time: an invitation **With Microsoft** or with your own server cancels the password links sent to the person earlier, the link of a password invitation and a password reset link alike. A cancelled link is refused, like an expired one.

## Multi-Role Assignment

Users can be assigned multiple roles. Their effective permissions are the combination of all assigned roles: if any role grants access to a resource, the user has that access.

Clearing every role does not delete the account. The user falls back to the **Contact** system role, keeps no access, and shows as **Pending access** in the grid. You cannot remove your own last role, so you cannot lock yourself out.

## Enabled and disabled users

Your subscription includes **unlimited users**. The **Enabled** switch controls who can sign in:
- **Enabled users**: Can log in and use Kadratis
- **Disabled users**: Keep their data but can no longer log in
- Toggle the **Enabled** switch when editing a user to control access

## Users managed by Microsoft Entra

Accounts with the account type **Microsoft Entra** are owned by your directory. Their profile is refreshed from Entra in two moments:

- **At every sign-in**, from the person's own Microsoft profile
- **Every night**, by the daily directory sync, if a Microsoft Entra administrator has approved it. See [Authentication](authentication.md).

Both refresh the same fields: first name, last name, job title, business phone, mobile phone, and the department and company, matched by name against records that already exist in Kadratis. Empty values in the directory never clear what is stored in Kadratis.

People who are also contributors get their **Manager** from the directory as well, with the nightly sync. Kadratis matches the manager in Entra to their Kadratis account and writes it on the contributor profile, where the field becomes read-only. A manager who has no Kadratis account yet is picked up by a later sync. See [Contributors](portfolio-team-members.md).

When editing one of these users, the email, name, job title and phone fields are locked, with the note:

> This user is managed by Microsoft Entra ID. Directory fields cannot be edited here. Last synced from Microsoft Entra: {date}

You can still manage their roles, company, department and the Enabled switch.

A Microsoft Entra account cannot be sent an invitation or a password reset. A password it held before it was linked stays valid. **Unlink from Microsoft** in the row menu makes it a local account again.

If someone is removed from your directory, or their directory account is deactivated, the nightly sync disables their Kadratis account. They are signed out immediately and their data is kept.

## Just-in-time sign-in with Microsoft

When single sign-on is connected, a person who signs in with Microsoft for the first time gets a Kadratis account automatically. If an account with the same email address already exists, Kadratis e-mails a confirmation link to that address instead. The e-mail names the Microsoft account that asked for it, and another sign-in within 5 minutes sends no new link. The account is linked to the Microsoft identity once the person confirms from that link, within the lifetime of a password reset link (1 hour by default), and keeps its password. An **Invited** account that has no password yet is linked at its first Microsoft sign-in without a confirmation link, and enabled. Another **Invited** account is enabled at its next Microsoft sign-in. An account already linked to another Microsoft identity keeps that link. Without an email service, an existing account cannot be linked this way.

A new account starts with the **Contact** system role and no permissions. The person sees a page saying:

> Your account has no access yet. Ask your administrator to grant you access.

Administrators receive an email when this happens. To give the person access, open **Administration → Users**, find them by their **Pending access** status, and assign a role.
## Sign-in with OpenID Connect

When [OpenID Connect](authentication.md#openid-connect) is on, first sign-ins follow the same rules: a new person gets an account with the **Contact** role, an existing account is linked after a confirmation by email, and an **Invited** account without a password is linked at once.

Three points differ from Microsoft Entra:

- Kadratis takes only the first and last names from the server, when the account has none. Every field stays editable here.
- No sync runs at night. When someone leaves, disable their account in Kadratis.
- An account linked to the wrong person, or to an account created again on the server, is released with **Unlink from single sign-on**.

A linked account cannot be sent an invitation or a password reset. A password it held before it was linked stays valid. See [What happens to the accounts](on-premise/sso-openid-connect.md#accounts).
