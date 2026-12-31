# OpenID Connect single sign-on (Keycloak)

People sign in to Kadratis with their company account, kept by your own OpenID Connect server. This guide takes you from an empty Keycloak client to a working sign-in. It applies to a cloud workspace and to an on-premise installation: the screen and the steps are the same.

## What you get

- A **Sign in with Keycloak** button on the sign-in page, with the name you choose in place of Keycloak.
- An account created at the first sign-in, with no rights until an administrator gives a role.
- Existing Kadratis accounts linked to the company account with the same email address.
- Passwords that keep working. An administrator with a password can still sign in when the server is down.

Kadratis reads who the person is: identifier, email address and name. Roles are given in Kadratis. The groups of your server are not read, its directory is not synchronized, and signing out of Kadratis does not sign the person out of the server.

A workspace has one provider at a time: OpenID Connect or [Microsoft Entra ID](../authentication.md#microsoft-entra-id).

## Before you start { #before-you-start }

You need:

- **Rights in Kadratis**: Organization and Users at Admin level, and access to all data. The Administrator role with access to all data has them.
- **A password on one administrator account**, to get in if the server stops answering.
- **An administrator account in Keycloak**, on the realm that holds your people, and two accounts in that realm: yours for the test, and an ordinary one to check the result. [Step 3](#keycloak-accounts) creates them.
- **HTTPS** on Kadratis and on your server, with valid certificates.
- **A network path** from Kadratis to your server, and from the browsers of your people to your server, at the same address.
- **Clocks on time** on both sides. Kadratis accepts a difference of 60 seconds.

In the cloud, your server must be reachable from the internet, with a certificate signed by a public authority. An address on a private network is refused.

### On an on-premise installation { #on-premise-prerequisites }

Check three more points. The commands are for an installation with Docker Compose in `/opt/kanap`.

**1. The configuration file.** `.env` must hold:

- `APP_BASE_URL`: the exact address people open. The return address is built from it.
- `SETTINGS_ENCRYPTION_SECRET`: Kadratis encrypts the client secret with it. If the variable is missing, generate a value with `openssl rand -hex 32` and add it. Keep it if it already has a value, under this name or its former one, `AI_SETTINGS_ENCRYPTION_SECRET`: changing it makes the secrets already stored unreadable.

After a change of the file, recreate the API:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

**2. The certificate of your server.** When it is signed by your company's own authority, the API must know that authority. Copy the certificate of the authority as a PEM file:

```bash
cd /opt/kanap
cp /path/to/company-ca.pem infra/certs/company-ca.pem
chmod 644 infra/certs/company-ca.pem
echo 'NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem' >> .env
docker compose -f infra/compose.onprem.yml up -d api
```

If `NODE_EXTRA_CA_CERTS` is already in `.env`, add your certificate to the file it names instead. See [Certificates from an internal authority](configuration.md#optional-certificates-from-an-internal-authority).

**3. The network.** Ask the API to read your server, with your own address in place of the example:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml exec -T api node -e 'fetch("https://sso.example.com/realms/company/.well-known/openid-configuration").then(async r=>console.log(r.status,(await r.json()).issuer),e=>console.log(e.cause?.code||e.message))' </dev/null
```

A line with `200` and the address of your server means the API reaches it and accepts its certificate. The address on that line is the one to enter in Kadratis. Otherwise the line gives the cause: `ENOTFOUND` for a name the API cannot resolve, `ECONNREFUSED` for a closed port, `UNABLE_TO_VERIFY_LEAF_SIGNATURE` for an unknown authority.

An **email service** is not required. Without it, Kadratis cannot link an existing account, because the link is confirmed by email. See [What happens to the accounts](#accounts).

## Step 1: copy the return address { #return-address }

The return address is where your server sends people back after they sign in.

1. In Kadratis, open **Administration → Authentication**.
2. In the **OpenID Connect** card, click **Set up**, find **Return address** and click **Copy**.

It is the address of your workspace followed by `/api/auth/oidc/callback`, for example `https://kadratis.company.com/api/auth/oidc/callback`. Each workspace has its own.

## Step 2: create the client in Keycloak { #keycloak-client }

These steps follow the admin console of Keycloak 26. Its labels are given in English.

1. Open the admin console. Under **Manage realms**, choose the realm that holds your people. To create one, click **Create realm**, enter a **Realm name** and click **Create**. Leave the `master` realm to the administration of Keycloak.
2. Open **Clients** and click **Create client**.
3. On **General settings**:
    - **Client type**: **OpenID Connect**
    - **Client ID**: `kadratis`, or another name of your choice
    - Click **Next**.
4. On **Capability config**:
    - **Client authentication**: **On**. The client then has a secret.
    - **Authentication flow**: keep **Standard flow** checked. The other boxes stay clear.
    - **Require PKCE**: optional. Kadratis always sends it. To require it, choose **On**, with **S256** as **PKCE Method**.
    - Click **Next**.
5. On **Login settings**:
    - **Valid redirect URIs**: paste the return address copied in step 1, exactly as it is.
    - Leave the other fields empty.
    - Click **Save**.
6. Open the **Credentials** tab of the client. **Client Authenticator** stays on **Client Id and Secret**. Copy the **Client Secret**.

Leave the other settings of the client as they are.

## Step 3: check the accounts in Keycloak { #keycloak-accounts }

Kadratis recognizes a person by their email address at the first sign-in. Each account therefore needs an address, marked as verified.

1. Open **Users** and choose an account.
2. Check that **Email** is filled in and that **Email verified** is **On**. Click **Save** after a change.

To create a test account, open **Users**, click **Create new user**, set **Email verified** to **On**, enter a **Username**, an **Email**, a **First name** and a **Last name**, then click **Create**. On its **Credentials** tab, click **Set password**, turn **Temporary** off, then save. Without a first name, a last name and a lasting password, Keycloak asks the person for them at the first sign-in.

When your accounts come from an LDAP directory or Active Directory, Keycloak treats their addresses as not verified unless you say otherwise. Open **User federation**, your provider, **Advanced settings**, and turn **Trust Email** on. Then check **Email verified** on one of the accounts.

## Step 4: enter the settings in Kadratis { #settings }

Go back to **Administration → Authentication**, to the **OpenID Connect** card.

| Field | What to enter |
|-------|---------------|
| **Name shown on the button** | The name your people know, for example `Keycloak` or the name of your company account. The button says **Sign in with Keycloak**. 60 characters at most. |
| **Server address** | The address of Keycloak, then `/realms/` and the name of the realm: `https://sso.example.com/realms/company`. To read it in Keycloak, open **Realm settings**, **General** tab, and click **OpenID Endpoint Configuration**: it is the value of `issuer`. |
| **Client ID** | The **Client ID** of step 2, for example `kadratis`. |
| **Client secret** | The **Client Secret** copied in step 2. Kadratis stores it encrypted and never shows it again: a saved secret shows as dots, with **Replace**. |
| **Scopes** | Leave it empty. The default, `openid profile email`, suits Keycloak. |
| **Email field** | Leave it empty. The default, `email`, suits Keycloak. Enter another field only when your server puts the address elsewhere. The test lists the fields received. The server verifies the address of the `email` field only. While the next setting is on, another field is accepted when it holds that same address. |
| **Accept verified email addresses only** | Keep it on. An existing account is found by its email address, so the address must belong to the person. Turn it off only if your administrators set every address on the server and people cannot change their own. |

## Step 5: test { #test }

The test is a real sign-in with your own account on the server. It creates no account, links nothing and leaves your Kadratis session as it is.

1. Click **Save and test**. On settings already saved, the button says **Test**.
2. Sign in on the page of your server. If you already have a session there, you come back at once. To test with another account, sign out of the server first.
3. You return to the card, with the result.

When the test passes, the card says **The test passed. You can turn this sign-in on.** Below, **Fields received** shows what your server sent about you. Check that the email address is the right one.

When it fails, the card gives the cause and what to correct, then the technical detail in brackets. Look the message up in [Messages](#messages), correct the setting and test again.

You have 10 minutes to sign in, in the browser that started the test.

## Step 6: turn on { #turn-on }

1. Click **Turn on**. The button appears once the saved settings have passed a test. If the workspace is connected to Microsoft Entra ID, disconnect it first.
2. If no administrator has a password, Kadratis asks for a confirmation. Cancel, and set a password for one administrator first, with **Forgot password** on the sign-in page.
3. The card says **On: people can sign in with Keycloak**. The button is now on the sign-in page.

Check it in a private window: open the address of the workspace, click the button and sign in with an ordinary account. A person without a role in Kadratis sees **Access pending**: the sign-in works, and the person waits for a role. See [What happens to the accounts](#accounts).

## What happens to the accounts { #accounts }

| The person who signs in | What Kadratis does |
|-------------------------|--------------------|
| Has no account in Kadratis | Creates one with the **Contact** role, which opens nothing. The administrators receive an email, if the installation sends emails. Give the person a role in **[Users](../users.md)**, where they show as **Pending access**. |
| Was invited, or imported with the status `invited`, and has no password yet | Links the account at once and enables it. The person has the roles you gave. |
| Already has an account with the same email address | Sends a confirmation link to that address. The person opens it, confirms, then signs in again. The link stays valid for the lifetime of a password reset link, 1 hour by default. Another sign-in within 5 minutes sends no new email. |
| Has a disabled account, or an account with the status **Contact** | Refuses the sign-in. |

Good to know:

- After the first sign-in, Kadratis recognizes the person by the permanent identifier of their account on the server. A change of email address on the server keeps the same Kadratis account. The address in Kadratis stays as it was.
- First and last names come from the server when the account has none. They stay editable in Kadratis, and the server does not overwrite them.
- A linked account keeps its password. The person can use either way in.
- While an account is linked, **Forgot password** sends it nothing. A person who knows their password can change it in **[My account](../my-account.md)**.
- To block a person, disable their account in Kadratis: they are signed out at once. Disabling the account on the server only stops the next sign-ins with the server. An open session goes on, and a password still works.
- To give rights from the first sign-in, [invite the person](../users.md#invitations) with **With Keycloak** and choose their roles beforehand. On an installation without an email service, load the people from a [users file](../users.md#users-csv) with the status `invited` and their role.

## Change the settings { #change }

- **The name on the button**: change it and click **Save**. The sign-in stays open.
- **Another field, or a new client secret**: use **Save and test**. The sign-in is closed from the moment the settings are saved until a test passes, then opens again by itself. People with a password can sign in meanwhile.
- **Server address**: it is locked while the sign-in is on, because the accounts are linked to that server. To change it, disconnect, then set up the new server.

**Test** also works while the sign-in is on. If it fails on unchanged settings, the sign-in stays open.

Every change appears in the page's history and in the [Audit log](../audit-log.md), without the secret.

## Disconnect { #disconnect }

**Disconnect** removes the button from the sign-in page and deletes the settings with their secret. Every linked account becomes a local account and keeps the password it has. Before that, a confirmation says how many accounts have a password and how many have none. People without a role other than **Contact** are not counted: they have no access. See [Disconnecting](../authentication.md#disconnecting).

If you connect a server again later, enter the settings again. The accounts are then linked again as described in [What happens to the accounts](#accounts).

For settings that are not turned on, the button is **Remove**. It deletes them and touches no account.

## Messages { #messages }

### On the Authentication page, during a test { #messages-test }

The card adds the technical detail in brackets after the message.

| Message | Cause | What to do |
|---------|-------|------------|
| **The server address must start with https://. If yours does, the server publishes an http address for itself: correct its public address.** | The address entered starts with `http://`, or your server announces `http://` addresses. The detail names the address concerned. | Enter the `https://` address. If it already is, set the public address of Keycloak (its `hostname` option) to the full `https://` address, and check that your reverse proxy passes the protocol on. |
| **The server address is not valid. It looks like https://sso.example.com/realms/company.** | The address is incomplete, or holds a user name and a password. | Copy the address again, as in [step 4](#settings). |
| **The server address leads to a private network, which cannot be reached from here. Use a public address.** | In the cloud, the name of the server leads to an internal address. | Publish the server on the internet, or use its public name. |
| **The name of the server is unknown. Check the server address.** | Kadratis cannot find the name of the server. | Check the spelling. On site, check that the API container resolves the name, with the command of [Before you start](#on-premise-prerequisites). |
| **The server cannot be reached. Check the server address and the network between the two servers.** | The connection is refused or cut. | Check that the server runs, its port, and the firewall between Kadratis and the server. |
| **The server did not answer in time.** | No answer after 10 seconds: a slow server, or a firewall that drops the requests. | Check the load of the server and the firewall, then test again. |
| **The certificate of the server is not accepted. It must be valid and signed by an authority this installation knows.** | The detail says which: `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` or `SELF_SIGNED_CERT_IN_CHAIN` for an unknown authority, `CERT_HAS_EXPIRED` for an expired certificate, `ERR_TLS_CERT_ALTNAME_INVALID` for a certificate made for another name. | Unknown authority, on site: give its certificate to the API, see [Before you start](#on-premise-prerequisites). In the cloud: use a certificate from a public authority. Otherwise renew the certificate, or use the name it was made for. |
| **No OpenID Connect configuration at this address. Check the server address: with Keycloak it ends with /realms/ and the name of the realm.** | The address answers, and it is not the address of a realm. `HTTP 404` often means a wrong realm name. | Check the name of the realm, with its upper and lower case. If your Keycloak answers under `/auth`, keep it: `https://sso.example.com/auth/realms/company`. |
| **The server publishes another address for itself. Enter that one as the server address.** | You entered another name of the same server, such as an internal name. The detail gives the address the server announces. | Enter the address of the detail. If it is wrong, correct the public address in Keycloak. |
| **The server signs with an algorithm that is not accepted. Choose RS256, PS256 or ES256 for this client.** | The client signs its tokens with a shared secret (HS256), or with an algorithm Kadratis does not accept. | In Keycloak, open the client, **Advanced** tab, and choose **RS256** as **ID token signature algorithm**. |
| **The server refused the client ID or the client secret. Check both.** | Wrong client ID, wrong or renewed secret or disabled client. | Copy the **Client ID** and the **Client Secret** again. Check that the client is enabled. |
| **The server does not let this client open its sign-in page. In Keycloak, check Standard flow on the client.** | The sign-in page of the server is turned off for this client. | In Keycloak, open the client, tab **Settings**, check **Standard flow** and save. |
| **The server does not accept the return address. Add the one shown here to the client.** | The return address is missing from the client, or written differently. | Paste the address of the detail into **Valid redirect URIs** and save the client. |
| **The server refused the scopes. Check them, or empty the field to use the default.** | A scope does not exist on the server, or is not given to this client. | Empty **Scopes**. In Keycloak, check that `profile` and `email` are on the **Client scopes** tab of the client. |
| **The server refused the sign-in.** | The server refused for a reason of its own, given in the detail. For example, the person cancelled. | Follow the detail, and look at the events of the server. |
| **The server's answer is not valid for this client. Check the server address and the client ID.** | The answer was made for another client, another server or another sign-in. | Check the address and the client ID, then test again. |
| **The clocks of the two servers are too far apart. Set both to the correct time.** | More than 60 seconds between the two servers. The detail gives the difference. | Turn on time synchronization (NTP) on both servers. |
| **The server gave no email address. Check the email field and the scopes, and that this account has an address.** | The account you signed in with has no address, or the address is in another field. The detail gives the field Kadratis read. | Fill in **Email** on the account. If the address is in another field of **Fields received**, enter the name of that field in **Email field**. |
| **The email field does not hold an email address. Choose another field.** | The field holds something else, such as a user name. | Correct **Email field**, or empty it to read `email`. |
| **The server says this email address is not verified. Have it verified there, or turn off "Accept verified email addresses only".** | The server marks the address as not verified, or does not say. With another **Email field**, its address differs from the one in `email`. | See [step 3](#keycloak-accounts). |
| **The test expired, or ended in another browser. Start it again.** | More than 10 minutes on the page of the server, a return in another browser, or a page of the test opened a second time. On site, this also happens when you open Kadratis at another address than `APP_BASE_URL`. | Open Kadratis at its usual address and start the test again. |
| **The settings changed during the test. Start it again.** | Someone saved the settings while you were signing in. | Start the test again. |
| **The sign-in did not complete. Try again.** | An unexpected answer. | Test again. If it persists, note the detail and contact support. |

### On the Authentication page, when you save or turn on { #messages-save }

| Message | Cause | What to do |
|---------|-------|------------|
| **To save the client secret, add SETTINGS_ENCRYPTION_SECRET to the configuration file, then restart.** | On site, the installation has no encryption secret. | See [Before you start](#on-premise-prerequisites). |
| **The name shown on the button, the server address and the client ID are required.** | One of these fields is empty. | Fill it in. |
| **Enter the client secret.** | No secret is saved for this server. | Enter the client secret. |
| **The address changed: enter it again.** | You changed the server address. The saved secret is only sent to the server it was entered for. | Enter the client secret of the new server. |
| **The saved client secret can no longer be read. Enter it again.** | `SETTINGS_ENCRYPTION_SECRET` changed since the secret was saved. | Enter the client secret again, or put the former value back. |
| **Enter the scopes as words separated by spaces, such as openid profile email.** | The field holds a character that is not allowed, such as a quotation mark. | Empty the field, or correct it. |
| **Disconnect before changing the server address.** | The sign-in is on. | See [Change the settings](#change). |
| **Save the settings first.** | The settings were removed meanwhile. | Enter and save them again. |
| **Test the saved settings first.** | The settings changed since the last successful test. | Click **Test**. |
| **This workspace already uses another sign-in provider. Disconnect it first.** | The workspace is connected to Microsoft Entra ID. | Disconnect Microsoft Entra ID, then turn on. |
| **People sign in with these settings. Disconnect first.** | The sign-in was turned on meanwhile. | Reload the page, then use **Disconnect**. |
| **Single sign-on is not connected for this workspace.** | The workspace was disconnected meanwhile. | Reload the page. |
| **Set a password of at least 8 characters for your own account first.** | You are disconnecting, and your own account has no password. | Enter a password in the confirmation. |
| **The OpenID Connect settings could not be loaded.** / **The OpenID Connect settings could not be saved.** / **The test could not start.** / **The sign-in could not be turned on.** | Kadratis did not answer, or too many tests were started within a minute (10 at most). | Wait a minute, reload the page and try again. |
| **The application address is not configured. Ask your administrator to set it.** | On site, `APP_BASE_URL` is missing. | See [Before you start](#on-premise-prerequisites). |

An invitation can also be refused with **This sign-in is not set up for the workspace.** The sign-in is off, or closed until a test passes. Test the settings, or invite the person with a password.

### On the sign-in page { #messages-sign-in }

| Message | Cause | What to do |
|---------|-------|------------|
| **A confirmation link has been sent to {email}. Open it to link your account, then sign in again.** | An account with this address exists. Its owner must confirm the link. | The person opens the email, confirms, then signs in again. |
| **Your account is linked. You can now sign in with it.** | The link is confirmed. | The person clicks the button of your server. |
| **This confirmation link has expired or was already used. Sign in again to receive a new one.** | The link is too old, already used, or replaced by a newer one. | The person signs in again and opens the latest email. |
| **Your account cannot be linked because this workspace does not send emails to confirm it. Ask your administrator.** | An account with this address exists, and the installation has no email service. | Set up the [email service](../email.md). Meanwhile, the person signs in with their password. |
| **This account is already linked to another sign-in account. Ask your administrator.** | The Kadratis account with this address is linked to another account of the server. This happens when the account was created again on the server. | In **[Users](../users.md)**, choose **Unlink from single sign-on** in the menu of the row. The person signs in again and confirms by email. |
| **Your account is not allowed to sign in. Ask your administrator.** | The Kadratis account is disabled, has the status **Contact**, or shares its address, case aside, with another account. | Enable the account, or invite the person. For two accounts of one address, correct the address of the one that is no longer used. |
| **The sign-in server did not give a usable email address for your account. Ask your administrator.** | The account on the server has no address, or an invalid one. | Correct the address on the server. |
| **The sign-in server has not verified your email address, so it cannot be used to sign in. Ask your administrator.** | The address is not marked as verified on the server. | See [step 3](#keycloak-accounts). |
| **This sign-in has expired. Try again.** | More than 10 minutes on the page of the server, a page of the server kept as a bookmark, or settings changed meanwhile. On site, also an address other than `APP_BASE_URL`. | The person opens the address of Kadratis and clicks the button again. |
| **The sign-in server does not answer. Try again later, or sign in with your password if you have one.** | The server is stopped or cannot be reached. | Check the server, then run **Test** on the Authentication page. |
| **This sign-in is not set up for the workspace. Ask your administrator.** | The sign-in was turned off, or closed for a change of settings, after the person opened the page. | The person reloads the sign-in page. If the button is gone or the message returns, check the card on the Authentication page. |
| **The sign-in did not complete. Try again or ask your administrator.** | Any other cause: a renewed secret, an expired certificate, a clock that is wrong. | Run **Test** on the Authentication page: it gives the cause. On site, the log of the API gives it too, on a line that contains `OpenID Connect sign-in refused`. |

Refused sign-ins are recorded in the [Audit log](../audit-log.md).

### On the pages of Keycloak { #messages-keycloak }

Some refusals stop on a page of Keycloak, and Kadratis is not told.

| Message | What to do |
|---------|------------|
| **Invalid parameter: redirect_uri** | The return address is missing from **Valid redirect URIs**. See [step 2](#keycloak-client). |
| **Client not found** | The client ID is wrong, or the client was deleted. |
| The person cannot sign in | The password or the account is to be corrected in Keycloak. |

## Another OpenID Connect server { #other-servers }

This sign-in is tested with Keycloak 26. Another server works if it follows the OpenID Connect standard on these points:

- It publishes its configuration at its address followed by `/.well-known/openid-configuration`, over HTTPS, without a redirect.
- It accepts the authorization code flow with PKCE (S256), for a client with a secret. The secret is sent in the body of the request (`client_secret_post`) or in its header (`client_secret_basic`).
- It signs its ID tokens with an RS, PS or ES algorithm: RS256, PS256 or ES256, or their 384 and 512 variants.
- It gives an email address and `email_verified`, in the ID token or in its userinfo answer.

Register the return address on that server, then follow steps 4 to 6. If the server does not send `email_verified`, the test says that the address is not verified. Read the note on **Accept verified email addresses only** in [step 4](#settings) before you turn that setting off.
