# Authentication

Configure single sign-on (SSO) for your organization. This page is available when the SSO feature is enabled, or when the workspace is connected to Microsoft, and it is not accessible from the platform-admin host.

## Where to find it

- Module: **Administration**
- Path: **Administration → Authentication**
- Route: `/admin/auth`
- Permission: `organization:reader` to view. Every action needs `organization:admin`, `users:admin` and access to all data

Organization at Reader or Admin level shows the connection, the sync results, the buttons and the switch, inactive. **Disconnect** and **Sync now** appear only to people with `users:admin` and access to all data. The actions change the accounts of the whole workspace, or lead to a sync that does: a connection to another directory, then the sync, disables the linked accounts that directory does not know. **Connect**, **Reconnect**, **Test sign-in**, **Grant access in Microsoft Entra**, **Sync now**, the switch under **Directory sync** and **Disconnect** need Organization at Admin level, `users:admin` and access to all data.

## Microsoft Entra ID

Connect Kadratis to your Microsoft Entra ID tenant for SSO:

1. Click **Connect**
2. Sign in with a Microsoft admin account
3. Grant the requested permissions
4. Users can now sign in with their Microsoft accounts

## SSO status

The **Microsoft Entra ID** card shows its state on the right:

- **Connected to Contoso (contoso.com) since 12 Nov 2026**: the name of the Microsoft directory, the domain of the account that made the connection, and the day it was made. Without the name (Microsoft did not give it), the line gives the domain; **Reconnect** fills it in. For a connection made before Kadratis kept them, the line gives only what is known, down to **Connected**. The card also shows the **Directory (tenant) ID**, read-only.
- **Not connected**: local authentication only.
- **The Microsoft application of this installation is not configured**: the workspace is connected, but the installation no longer has its Microsoft application (see [Microsoft Entra SSO](on-premise/sso-entra.md)). Microsoft sign-in and the directory sync stop, and **Disconnect** is the only action left.

## Actions

| Action | Description |
|--------|-------------|
| **Connect** | Start the Microsoft Entra setup flow |
| **Reconnect** | Re-run the setup flow (shown when already connected) |
| **Test sign-in** | Sign in with your Microsoft account to check the connection (shown when connected) |
| **Disconnect** | Remove the connection. Every Microsoft Entra account becomes a local account. See [Disconnecting](#disconnecting) |

While the workspace is not connected, **Sign in with Microsoft** on the sign-in page is greyed out, with **Sign-in with Microsoft is not set up for this workspace.** on hover. An installation without Microsoft sign-in shows no such button.

## Disconnecting

**Disconnect** opens a confirmation with two numbers: the accounts that keep their password, and the accounts that have none and will set one with **Forgot password** on the sign-in page. No email is sent to them. On an installation without email, the second line says that an administrator sets their password, as described in [Password Reset](on-premise/operations.md#password-reset). If your own account has no password, the confirmation asks you for one (at least 8 characters).

After the disconnect, every account linked to Microsoft is a local account: it keeps the password it has, and its history records the change. Sessions already open stay open. The daily directory sync stops and leaves these accounts alone. If you connect again later, existing accounts are linked again as described in [Just-in-time sign-in with Microsoft](users.md#just-in-time-sign-in-with-microsoft).

## Daily directory sync

This section appears below the Entra card once single sign-on is connected. Every night at 03:00 server time, Kadratis refreshes names, titles, phones, departments and companies from Microsoft Entra, refreshes the manager of the people who are contributors, and disables accounts that were removed or deactivated in the directory. The workspace's last active administrator stays active, even when the directory removed or deactivated them: their account becomes a local account, and they get access back with **Forgot password** on the sign-in page.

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
| The switch under **Directory sync** | Turns the daily sync on or off. On by default; it saves on its own. Off, no sync runs for the workspace: not the nightly one, not the first one after the approval, and **Sync now** is inactive. Microsoft sign-in keeps working. The state line then shows **Daily sync is off. Microsoft sign-in still works.** Each change appears in the page's history. |

Setup steps for the Entra app registration are in [Microsoft Entra SSO](on-premise/sso-entra.md).

## Sign-in limits

Kadratis limits repeated sign-in requests:

- **Password sign-in**: 60 requests per minute from the same IP address. After 5 failed attempts on one account from the same IP address within 15 minutes, that account cannot sign in from that address for 15 minutes. The same account can still sign in from another address, and other accounts from the same address. A successful sign-in resets the count.
- **Microsoft sign-in**: 60 requests per minute from the same IP address.

The limits per address are high because the staff of one organization often reach Kadratis from the same outbound address. Once a limit per address is reached, the person waits a minute and tries again. Behind a reverse proxy, Kadratis counts each person's own IP address, as long as the proxy passes it on.

Sign-ins and failed sign-ins appear in the [Audit Log](audit-log.md). When 5 failed attempts block an account from an address, one failed sign-in with the reason **Too many sign-in attempts** is recorded. Resetting the password with **Forgot password** lifts the block at once. The attempts refused during the 15 minutes that follow are not recorded, nor are requests stopped by a limit per address.
