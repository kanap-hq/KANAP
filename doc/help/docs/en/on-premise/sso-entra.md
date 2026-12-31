# On-Premise: Microsoft Entra SSO Setup

This guide explains how to enable Microsoft Entra (Azure AD) SSO for an on-premise Kadratis deployment.
Entra SSO is optional; if you do not configure it, local email/password authentication remains available.
For another provider, such as Keycloak, see [OpenID Connect SSO](sso-openid-connect.md). A workspace uses one provider at a time.

## Overview

Kadratis uses the OAuth2/OIDC authorization code flow as a confidential client.
Each on-prem customer **must register their own Entra application** and give Kadratis its four values.

### What the customer provides

- An Entra App Registration **in their tenant**
- Its application (client) ID and a client secret
- The authority, pointing to their tenant
- The redirect URI, matching their Kadratis URL

The four values are entered on **Administration → Authentication**, in the **Microsoft Entra application** card, or set in the configuration file (`ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_AUTHORITY`, `ENTRA_REDIRECT_URI`).

## Prerequisites

- An HTTPS address for Kadratis that your users' browsers can reach (reverse proxy in front of the API). An internal name works: Microsoft only redirects the user's browser to it.
- Ability to create an App Registration and grant admin consent in Entra
- Outbound connectivity from the Kadratis API container to:
  - `login.microsoftonline.com` (OIDC metadata, token exchange, JWKS)
  - `graph.microsoft.com` (profile enrichment at sign-in and the daily directory sync)

## Step 1: Create an App Registration (Entra)

1. Open **Microsoft Entra ID → App registrations → New registration**
2. Name: `Kadratis (on-prem)`
3. Supported account types: **Single tenant** (recommended)
4. Redirect URI (Web):  
   `https://<your-kanap-domain>/api/auth/entra/callback`
5. Save and record:
   - **Application (client) ID**
   - **Directory (tenant) ID**

## Step 2: Create a Client Secret

1. Go to **Certificates & secrets**
2. Create a new **Client secret**
3. Copy the **secret value** (it is shown only once)

## Step 3: API permissions

Kadratis needs two sets of permissions: delegated permissions for interactive sign-in, and one application permission for the daily directory sync.

### Delegated permissions (sign-in)

Every sign-in request asks Entra for exactly these scopes:

```
openid profile email offline_access User.Read
```

Add all five as **configured** permissions on the app registration:

1. Open **App registrations → your Kadratis app → API permissions**
2. **Add a permission → Microsoft Graph → Delegated permissions**
3. Select `openid`, `profile`, `email`, `offline_access` and `User.Read`
4. Click **Add permissions**

`User.Read` lets Kadratis read the signed-in person's own profile from Microsoft Graph so it can fill in their name, job title, phones, department and company. Keep it. It is a separate permission from `User.Read.All`. Without it, users are prompted for consent at every sign-in or the sign-in fails.

!!! warning "Add the OIDC scopes before granting admin consent"
    Tenant-wide admin consent rewrites the app's grant to match the **configured** permission list. `openid`, `profile`, `email` and `offline_access` are usually listed under "Other permissions granted" and are not configured by default, so a tenant-wide consent would drop them and break existing sign-ins. The Azure portal shows this warning itself. Add the four scopes as configured delegated permissions first, then grant consent.

### Application permission (daily directory sync)

The nightly directory sync runs without a signed-in user, so it needs an application permission:

1. **API permissions → Add a permission → Microsoft Graph → Application permissions**
2. Select **`User.Read.All`**
3. Click **Add permissions**

`User.Read.All` also covers the manager of each account, which Kadratis writes on the contributor profile of the people who are contributors. Nothing else to add for that.

The new row now shows the status **Not granted** with an orange warning. That is expected. The permission becomes usable once a Microsoft Entra administrator grants tenant-wide consent, which is done from Kadratis in [Step 6](#step-6-authorize-the-daily-directory-sync).

Who does what:

- **Kadratis Cloud**: Kadratis operates the service, owns the app registration and adds the permission. The customer's Entra administrator only grants consent.
- **On-premise**: the customer's own IT owns the app registration, so they add the permission and grant consent.

### If you do not want Graph calls at sign-in

```
ENTRA_ENRICH_PROFILE=false
```

This only skips the Microsoft Graph `/me` call made during sign-in. Names and other profile fields then come from the ID token alone. It does not turn off the daily directory sync, which uses its own application permission.

## Step 4: Enter the application in Kadratis

1. Sign in to Kadratis as an Administrator with access to all data
2. Go to **Administration → Authentication**
3. In the **Microsoft Entra application** card, click **Set up** and fill in:
   - **Application (client) ID**: the value recorded in Step 1
   - **Client secret**: the value copied in Step 2
   - **Authority**: `https://login.microsoftonline.com/<tenant-id>`, with the **Directory (tenant) ID** recorded in Step 1
   - **Redirect URI**: leave it empty to use the address of the installation followed by `/api/auth/entra/callback` (shown in grey). Fill it in only when the address registered in Step 1 differs.
4. Click **Save**. The **Sign in with Microsoft** button and the **Microsoft Entra ID** card follow at once, with no restart.
5. Click **Test**. With a tenant-specific authority, Kadratis asks Microsoft for a token of the application and shows **Microsoft issued a token to the application**. On a failure, the card gives the cause and Microsoft's own message.

Notes:
- The authority should be **tenant-specific** for on-prem. With `organizations` in its place, **Test** only reads the authority, and the secret is checked at the first sign-in.
- The redirect URI must match **exactly** what you registered in Entra.
- Make sure `APP_BASE_URL` is set to the exact address users open (scheme, host and port when it is not standard). The post-login redirect and the default redirect URI are built from it. Without it, Microsoft sign-in answers "application URL is not configured".
- Kadratis stores the client secret encrypted with `SETTINGS_ENCRYPTION_SECRET`. Without that variable in the configuration file, the card cannot save the secret. See [Optional: AI features](configuration.md#optional-ai-features) for the variable.
- The client secret is never shown again. A saved secret shows as dots with **Replace**. A new authority asks for the secret again.

### Alternative: the configuration file

You can set the application in the configuration file instead:

```bash
# Entra SSO (on-prem): all four are required together
ENTRA_CLIENT_ID=<application-client-id>
ENTRA_CLIENT_SECRET=<client-secret>
ENTRA_AUTHORITY=https://login.microsoftonline.com/<tenant-id>
ENTRA_REDIRECT_URI=https://kadratis.company.com/api/auth/entra/callback
```

The file wins. As soon as it sets one of the four variables, the card shows the file's values, locked, and names the variables the file is missing. Microsoft sign-in stays off until the four are known, and the API log says which ones are missing at start. **Test** still works on a locked card. To manage the application on the screen again, remove those lines from the file and restart Kadratis.

After changing the file, recreate the API container so it picks up the new configuration. A plain `restart` keeps the old values.

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

## Step 5: Connect Entra in Kadratis

1. Log in as an admin
2. Go to **Administration → Authentication**
3. In the **Microsoft Entra ID** card, click **Connect**
4. Approve consent in Entra
5. Use **Test sign-in** to confirm end-to-end login

## Step 6: Authorize the daily directory sync

The **Daily directory sync** block appears on **Administration → Authentication** once Entra is connected. Until a Microsoft Entra administrator approves it, the block shows:

> Not authorized yet. A Microsoft Entra administrator must grant Kadratis permission to read directory users.

To approve it:

1. Sign in to Kadratis as an admin who is also a Microsoft Entra administrator
2. Go to **Administration → Authentication → Daily directory sync**
3. Click **Grant access in Microsoft Entra**
4. Approve the request on Microsoft's consent page

You come back to Kadratis with the message **Access granted. The first sync is running.** The "Not authorized yet" line disappears.

You can also grant the consent from the Azure portal with **Grant admin consent for &lt;tenant&gt;** on the API permissions page. Kadratis then only notices at the next sync. Click **Sync now** to check immediately. Because Kadratis caches its Microsoft token, the first attempt right after a portal grant can still report "not authorized". Click **Sync now** again and it succeeds. The nightly run recovers on its own in any case.

## The daily directory sync

Once authorized, Kadratis contacts Microsoft Graph every night at 03:00 UTC (the clock of the API container) and, for every user linked to Entra:

- Refreshes first name, last name, job title, business phone, mobile phone
- Matches the directory department and company **by name** against existing Kadratis records. Nothing is created automatically, and a name with no match leaves the assignment unchanged. The department is looked up in the person's company; without a company, a department name that several companies share changes nothing. A new company clears a department of the old one.
- Sets the interface language only if the person has not chosen one
- Disables the Kadratis account if the person was removed from the directory, or if their directory account was deactivated (`accountEnabled` is false)

Empty directory values never clear data already in Kadratis.

Disabling an account signs the person out immediately and blocks any further sign-in. Their data and history are kept.

The workspace's last active administrator stays active, even when the directory removed or deactivated them, and the block names them: **Account kept active (last administrator): {name}**. Their account becomes a local account, out of the sync from then on: **Forgot password** on the sign-in page sends them a link to set a password. Without e-mail configured, set it as described in [Password Reset](operations.md#password-reset). One sync runs at a time per workspace: while one runs, **Sync now** does nothing and shows **A sync is already running.**


The block on **Administration → Authentication** reports the outcome: **Last synced {date}: N accounts refreshed, N disabled.** after a successful run, or **The last sync failed: {message}** otherwise. **Sync now** runs the same job on demand.

## Disconnecting

**Disconnect** on **Administration → Authentication** removes the connection and makes every account linked to Entra a local account, after a confirmation that gives how many accounts keep their password and how many have none. No email is sent. With email configured, an account without a password sets one with **Forgot password** on the sign-in page. Without email, set it as described in [Password Reset](operations.md#password-reset). An administrator without a password gives one in the confirmation. The daily directory sync stops for the workspace.

## Troubleshooting

- **SSO_NOT_CONFIGURED**: the Microsoft application of the installation is missing one of its four values, or the workspace is not connected. Users see "Sign-in with Microsoft is not set up for this workspace."
- **ENTRA_TENANT_MISMATCH**: You connected one tenant but are trying to sign in from another. Users see "This Microsoft account belongs to a different organization than the one connected to this workspace."
- **ENTRA_EMAIL_UNVERIFIED**: The Microsoft account email address is not verified, so it cannot be used to sign in.
- **ENTRA_NOT_ALLOWED**: The Kadratis account is disabled, has the status **Contact**, or shares its address, case aside, with another account. Users see "Your account is not allowed to sign in. Ask your administrator." Enable the account or invite the person. For two accounts of one address, correct the address of the one that is no longer used.
- **ENTRA_ACCOUNT_LINKED**: The Kadratis account with this email address is already linked to another Microsoft account and keeps that link. Users see "This account is already linked to another Microsoft account. Ask your administrator." An administrator removes that link with **Unlink from Microsoft** in the row menu of the users list.
- **ENTRA_LINK_NEEDS_EMAIL**: An account with this email address already exists. Kadratis links an existing account to Microsoft only after a confirmation link sent to its address, and no email service is configured. Accounts created at a first Microsoft sign-in, invited accounts that have no password yet and the daily directory sync are not affected.
- **Invalid Entra state / nonce**: The sign-in state expired or the Entra redirect did not return to the configured callback URL. Retry sign-in and verify that the redirect URI exactly matches the Entra app registration.
- **Bad redirect after login**: Check that `APP_BASE_URL` is the exact address users open. The redirect comes from `APP_BASE_URL`, and the `Host` and `X-Forwarded-Host` headers do not change it. Also check that the proxy sends `X-Forwarded-Proto`.
- **"Not authorized yet" on the directory sync**: either the application permission `User.Read.All` was never added to the app registration, or a Microsoft Entra administrator has not granted tenant-wide consent yet. Check both, then click **Sync now**.
- **Sign-ins started failing right after granting admin consent**: the consent replaced the app's grant with the configured permission list, dropping `openid`, `profile`, `email` and `offline_access`. Add them as configured delegated permissions and grant consent again.
- **Expired client secret**: Microsoft returns `AADSTS7000222`. Users only see the generic "Sign-in with Microsoft did not complete. Try again or ask your administrator." on the login page. To confirm the cause, look at **Administration → Authentication → Daily directory sync**: the failure line quotes the Microsoft error code. **Test** on the **Microsoft Entra application** card also shows it. Create a new client secret in **Certificates & secrets**, then click **Replace** on the card, enter the new value and click **Save**. When the configuration file sets the application, update `ENTRA_CLIENT_SECRET` and recreate the API (`docker compose -f infra/compose.onprem.yml up -d api`).
- **Microsoft did not answer in time**: every call to Microsoft stops after 10 seconds. Check that the API container reaches `login.microsoftonline.com` (proxy, firewall).

## Security Notes

- Do not commit `ENTRA_CLIENT_SECRET` to git. Keep `.env` readable by its owner only (`chmod 600 .env`).
- A secret entered on the screen is stored encrypted and never shown again. The page's history and the audit log record that it was set or replaced, never its value.
- Rotate the secret periodically.
- Use a dedicated app registration.
