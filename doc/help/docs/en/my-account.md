# My account

My account holds your own settings: your profile, your password, the email notifications you receive, the look of the app and the applications connected to your account. What you change here applies to you only.

## Where to find it

- Path: click your avatar (top right), then **My account**
- Route: `/settings`, with one address per tab:
    - `/settings/profile` (default): **Profile**
    - `/settings/security`: **Security**, shown when your account has a password of its own
    - `/settings/notifications`: **Notifications**
    - `/settings/appearance`: **Appearance**
    - `/settings/connected-apps`: **Connected apps**, shown when MCP is offered and you have MCP access (see [Connected apps](connected-apps.md))

An address of a tab you do not have opens **Profile**.

## Profile

Your personal information:

- **Email**, shown read-only
- **First name** / **Last name**
- **Job title**
- **Business phone** / **Mobile phone**
- **Language**: the language of the interface, or **Auto-detect (browser)**

Each field saves by itself: a text after a short pause or when you leave the field, the language as soon as you choose it. The state at the top right of the section says **Saving…**, then **Saved**. A value the server refuses shows its reason under the field, and the field shows the stored value again.

When your organization signs in with Microsoft Entra ID and your account comes from its directory, the directory writes your names, job title and phones. These fields are read-only, with an icon that says **Managed by your Microsoft directory**, even when the directory leaves one empty. Change them in your Microsoft directory: Kadratis takes the new values at your next sign-in. The language stays yours to choose.

When your account has neither a first nor a last name, a small window asks for them after you sign in. **Later** hides it in this browser. You can change both here at any time.

## Security

Change the password you sign in with. The tab shows when your account has a password of its own, an account linked to Microsoft or OpenID Connect included. It works whether or not email is set up on your installation.

1. Type your **Current password**
2. Type the **New password**, at least 8 characters, then type it again in **Confirm new password**
3. Click **Change password**

When the change succeeds, the fields empty and **Password changed.** shows beside the button. Your other devices are signed out within 15 minutes; this device stays signed in. A password reset or invitation link sent to you before the change no longer works. Connected applications and API keys stay active: to cut them, use [Connected apps](connected-apps.md).

A refusal shows under its field and keeps what you typed:

- the current password is not correct
- the new password is shorter than 8 characters
- the new password is the current one
- the two new passwords do not match

After five wrong current passwords within 15 minutes, the change is refused for 15 minutes. Signing in is not affected.

Each change and each refused current password is written to the [Audit log](audit-log.md), without the password.

## Notifications


Control which email notifications you receive.

**Master toggle**: Turn all email notifications on or off with the **Email notifications** switch at the top. It is off until you turn it on: nobody receives an email they did not ask for.

**Module categories** (each with its own enable/disable toggle):

| Module | Notification categories |
|-----------|------------------------|
| **Portfolio** | Status changes, when added to a team, team changes on items you lead, comments |
| **Tasks** | Assignment (as assignee, requestor, or viewer), status changes, comments |
| **Budget** | Expiration warnings, status changes, comments |
| **Technologies** | Vulnerabilities found on the technologies, and on the tracked software of the applications, that you own for IT: from the severity set for the workspace, or known to be exploited. Shown when vulnerabilities are followed |

**Expiration warnings** email the owners of a contract, an OPEX line or a CAPEX line 30, 14, 7 and 1 day(s) before its dates: a contract's next cancellation deadline, a contract's end when it will not renew (the end of its term, or its end of validity when that comes first), an OPEX or CAPEX line's end of validity. A contract that renews tacitly is not warned about the end of each term. Only owners who switched on Budget notifications and **Expiration warnings** receive them. The check runs every day at 08:00 UTC. Each reminder is sent once per day to each recipient, even if the check runs again that day, for example after a restart.

**Technology notifications** email the IT owners of a technology about its new vulnerabilities, and the IT owners of an application about those of its [tracked software](applications.md#tracked-software), after the check that finds them. An administrator chooses the lowest severity sent in the [IT landscape settings](it-ops-settings.md#vulnerabilities): **High** by default. The same settings name the people told when nobody is responsible. See [Vulnerabilities](vulnerabilities.md#email-notifications) for what is announced.

**Weekly Review Email**: Receive a periodic summary of your activity and upcoming items. Configure:
- **Day of the week** (e.g., Monday)
- **Time** (hour in your timezone)
- **Timezone**

Use the **Preview email** button to send yourself a test email and verify the format. A week with nothing to report sends no email, and the preview says so.

Each change is saved as soon as you toggle a switch or change a selection. The state at the top right of the page says **Saving…**, then **Saved**. A change the server refuses shows its reason at the top of the tab, and the switch or the list shows the saved value again.

## Appearance

Choose **Light**, **Dark** or **System** (follows your device). The choice applies at once, in this browser.

## Connected apps

The applications connected to your account and your API keys, each with the button that cuts it. **Create key** creates an API key for an MCP client. See [Connected apps](connected-apps.md).

## About Kadratis


Open **About Kadratis** from the user menu, below **Logout**. The menu entry also shows the version. The window shows:

- The version and the deployment (cloud or on-premise)
- On the cloud service, during a trial, the days left, with a **Choose a plan** link for billing administrators
- During a trial, the path chosen at the first opening, with **Change**, and **Show the first steps** when the first steps tile is hidden. See [My Dashboard](my-dashboard.md#trial-first-steps)
- Links to the release notes of this version, the documentation, kadratis.com and the source code (AGPL-3.0 license)
- On-premise, a link to the upgrade guide

**Support** lists where to get help:

- On the cloud service, email support is included. The support address opens an email that already holds the version, the workspace, the deployment and your browser. **Copy the details for support** copies the same details, to paste into a message.
- On-premise, if you have a support contract, write to the same address, with the same prefilled email and copy button. Otherwise, ask your question in GitHub Discussions or report a problem in GitHub Issues. A last link leads to the support offer.
