# Authentication

Choose how people sign in to your workspace with their company account. This page exists in every workspace, in the cloud and on-premise. It is not accessible from the platform-admin host.

Two kinds of provider are available:

- **[Microsoft Entra ID](#microsoft-entra-id)**: sign-in with Microsoft accounts, and a daily sync of the directory.
- **[OpenID Connect](#openid-connect)**: sign-in with your own server, such as Keycloak.

A workspace uses one of them at a time. To change, disconnect the first, then turn on the other. Passwords keep working beside either one.

## Where to find it

- Module: **Administration**
- Path: **Administration → Authentication**
- Route: `/admin/auth`
- Permission: `organization:reader` to view. Every action needs `organization:admin`, `users:admin` and access to all data

Organization at Reader or Admin level shows the connection, the sync results, the buttons and the switch, inactive. **Disconnect** and **Sync now** appear only to people with `users:admin` and access to all data. The actions change the accounts of the whole workspace, or lead to a sync that does: a connection to another directory, then the sync, disables the linked accounts that directory does not know. **Connect**, **Reconnect**, **Test sign-in**, **Grant access in Microsoft Entra**, **Sync now**, the switch under **Directory sync**, **Disconnect** and every action of the **OpenID Connect** card need Organization at Admin level, `users:admin` and access to all data.

On an on-premise installation, the **Microsoft Entra application** card appears below for the Administrator with access to all data, who runs the installation. Nobody else sees it. While nothing is set there, the card shows **Not set up** and the **Set up** button.

## Microsoft Entra ID

Connect Kadratis to your Microsoft Entra ID tenant for SSO:

1. Click **Connect**
2. Sign in with a Microsoft admin account
3. Grant the requested permissions
4. Users can now sign in with their Microsoft accounts

## SSO status

The **Microsoft Entra ID** card shows its state on the right:

- **Connected to Contoso (contoso.com) since 12 Nov 26**: the name of the Microsoft directory, the domain of the account that made the connection, and the day it was made. Without the name (Microsoft did not give it), the line gives the domain; **Reconnect** fills it in. For a connection made before Kadratis kept them, the line gives only what is known, down to **Connected**. The card also shows the **Directory (tenant) ID**, read-only.
- **Not connected**: nobody signs in with Microsoft.
- **Not connected: this workspace signs in with Keycloak**: OpenID Connect is on, under the name given to it. **Connect** is inactive until you disconnect it.
- **The Microsoft application of this installation is not configured**: the installation has no Microsoft application, or not all of its four values (see [The Microsoft application of the installation](#the-microsoft-application-of-the-installation)). Microsoft sign-in and the directory sync stop. A connected workspace keeps **Disconnect** as its only action.

## The Microsoft application of the installation

On an on-premise installation, the **Microsoft Entra application** card holds the application your organization registered in Microsoft Entra for Kadratis. Every workspace of the installation signs in through it. The steps to register it are in [Microsoft Entra SSO](on-premise/sso-entra.md).

| Field | Where to find the value |
|-------|-------------------------|
| **Application (client) ID** | Microsoft Entra admin center, **App registrations**, your application, **Overview** page. |
| **Client secret** | **Certificates & secrets** of the application. Copy the **Value** column, shown once when the secret is created. |
| **Authority** | `https://login.microsoftonline.com/` followed by the **Directory (tenant) ID** of the application's **Overview** page. |
| **Redirect URI** | The address to register in the application, under **Authentication**, **Web** platform. Left empty, Kadratis uses the address of the installation followed by `/api/auth/entra/callback`, shown in grey in the field. |

**Save** writes the four values and applies them at once: the **Sign in with Microsoft** button, the menu and the **Microsoft Entra ID** card follow without a restart. Microsoft sign-in works once all four are known. The client secret is never shown again: a saved secret shows as dots with **Replace**. It is kept for the authority it was entered for, so a new authority asks for it again. To remove the application, empty every field, choose **Save**, then confirm.

**Test** checks the values on the card, saved or not, and saves nothing:

- When the authority names your directory, Kadratis asks Microsoft for a token of the application. This checks the ID and the secret together. A green line says **Microsoft issued a token to the application**.
- With `organizations` or `common` in place of the directory, Kadratis only reads the authority. The secret is checked at the first sign-in.
- On a failure, the card says why (for example **The client secret has expired**), followed by Microsoft's own message.

Kadratis stores the secret encrypted with `SETTINGS_ENCRYPTION_SECRET`. Without that variable in the configuration file, the card cannot save a secret and says so under the field. If the encryption key changes, the saved secret becomes unreadable and the card asks for it again.

The configuration file wins. As soon as it sets one of `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_AUTHORITY` or `ENTRA_REDIRECT_URI`, the card shows the file's values, locked, and names the variables the file is missing. **Test** still works on it. To set the values on this page, remove those lines from the file and restart Kadratis.

Every save appears in the page's history and in the audit log, without the secret.

## Actions

These actions are on the **Microsoft Entra ID** card. Those of the other card are in [OpenID Connect](#openid-connect).

| Action | Description |
|--------|-------------|
| **Connect** | Start the Microsoft Entra setup flow |
| **Reconnect** | Re-run the setup flow (shown when already connected) |
| **Test sign-in** | Sign in with your Microsoft account to check the connection (shown when connected) |
| **Disconnect** | Remove the connection. Every linked account becomes a local account. See [Disconnecting](#disconnecting) |

While the workspace is not connected, **Sign in with Microsoft** on the sign-in page is greyed out, with **Sign-in with Microsoft is not set up for this workspace.** on hover. An installation without Microsoft sign-in shows no such button. When OpenID Connect is on, its button takes this place.

## Disconnecting

**Disconnect** opens a confirmation with two numbers: the accounts that keep their password, and the accounts that have none and will set one with **Forgot password** on the sign-in page. No email is sent to them. On an installation without email, the second line says that an administrator sets their password, as described in [Password Reset](on-premise/operations.md#password-reset). If your own account has no password, the confirmation asks you for one (at least 8 characters).

The confirmation is the same for Microsoft Entra ID and OpenID Connect. After the disconnect, every linked account is a local account: it keeps the password it has, and its history records the change. Sessions already open stay open. For Microsoft Entra ID, the daily directory sync stops and leaves these accounts alone. For OpenID Connect, the settings and the client secret are deleted.

If you connect again later, existing accounts are linked again as described in [Just-in-time sign-in with Microsoft](users.md#just-in-time-sign-in-with-microsoft) and [Sign-in with OpenID Connect](users.md#sign-in-with-openid-connect).

## Daily directory sync

This part of the **Microsoft Entra ID** card appears once single sign-on is connected. Every night at 03:00 server time, Kadratis refreshes names, titles, phones, departments and companies from Microsoft Entra, refreshes the manager of the people who are contributors, and disables accounts that were removed or deactivated in the directory. The workspace's last active administrator stays active, even when the directory removed or deactivated them: their account becomes a local account, and they get access back with **Forgot password** on the sign-in page.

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

## OpenID Connect

The **OpenID Connect** card connects your own server. The steps, from Keycloak to the first sign-in, are in [OpenID Connect single sign-on](on-premise/sso-openid-connect.md). **Set-up guide** on the card opens the same page.

1. Click **Set up**, copy the **Return address** and register it on your server.
2. Fill in **Name shown on the button**, **Server address**, **Client ID** and **Client secret**.
3. Click **Save and test**, and sign in on your server with your own account. The test creates no account and leaves your session as it is.
4. Click **Turn on**. The button **Sign in with** followed by the name appears on the sign-in page.

The card shows its state on the right:

| State | What it means |
|-------|---------------|
| **Not set up** | No settings are saved. |
| **Not set up: this workspace signs in with Microsoft** | The workspace signs in with Microsoft. You can prepare the settings and test them: **Turn on** waits until Microsoft Entra ID is disconnected. |
| **Saved, not tested yet** | The settings are saved and wait for a test. |
| **Tested, not turned on** | **Turn on** is available. |
| **Tested. Disconnect Microsoft Entra ID to turn it on** | The settings are ready, and the workspace still signs in with Microsoft. |
| **On: people can sign in with Keycloak** | The button is on the sign-in page, under the name you gave. |
| **Sign-in closed until the changed settings pass a test** | The settings changed after the sign-in was turned on. It opens again by itself once a test passes. |
| **The last test failed** | The card gives the cause and what to do. |

**Remove** deletes settings that are not turned on. **Disconnect** turns the sign-in off and makes the linked accounts local. See [Disconnecting](#disconnecting).

There is no directory sync with OpenID Connect: names stay editable in Kadratis, and a person who leaves is disabled in **[Users](users.md)**.

## Sign-in limits

Kadratis limits repeated sign-in requests:

- **Password sign-in**: 60 requests per minute from the same IP address. After 5 failed attempts on one account from the same IP address within 15 minutes, that account cannot sign in from that address for 15 minutes. The same account can still sign in from another address, and other accounts from the same address. A successful sign-in resets the count.
- **Sign-in with Microsoft or OpenID Connect**: 60 requests per minute from the same IP address.

The limits per address are high because the staff of one organization often reach Kadratis from the same outbound address. Once a limit per address is reached, the person waits a minute and tries again. Behind a reverse proxy, Kadratis counts each person's own IP address, as long as the proxy passes it on.

Sign-ins and failed sign-ins appear in the [Audit Log](audit-log.md). When 5 failed attempts block an account from an address, one failed sign-in with the reason **Too many sign-in attempts** is recorded. Resetting the password with **Forgot password** lifts the block at once. The attempts refused during the 15 minutes that follow are not recorded, nor are requests stopped by a limit per address.
