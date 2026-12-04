# Configuration file

The Configuration file page shows the environment variables of the installation, where each value comes from and, when it is not secret, the value. It answers "which value does Kadratis use?" without opening the server. The page is read only. The [Configuration reference](configuration-reference.md) describes each variable.

## Where to find it

- Module: **Administration**
- Path: **Administration → Installation → Configuration file**
- Route: `/admin/installation/configuration-file`
- Access: the **Administrator** role with access to all data. Anyone else sees the access denied page.

## What the page shows

The sentence at the top gives the rule: the configuration file is master. To set a value on a page of Kadratis, remove its line from `.env` and recreate the API container. It also gives the date Kadratis started: the file values are the ones read at that moment.

The variables are grouped by subject (deployment, addresses, sign-in and tokens, database, storage, email, and so on). Each line gives:

- the name of the variable and its description, in your language;
- the value that applies;
- where the value comes from;
- a link to the page that sets it, when a page of Kadratis offers the setting and you may open it.

| Origin | Meaning |
|--------|---------|
| **Set in the file** | The `.env` file sets the variable. A page of Kadratis cannot change it. |
| **Set on the screen** | The value was entered on a page of the installation (Email, Security, the web search key and limits of Kad, the Microsoft application of Authentication) and the file does not set it. |
| **Default value** | Neither the file nor a page sets it: Kadratis uses its default. |

"The value in the configuration file cannot be read and is ignored" under a line means the file sets a value Kadratis does not accept, such as a duration it cannot read. The value entered on the screen, or the default, applies instead.

A former name still set in the file (for example `PUBLIC_APP_URL`) has a line of its own that names the variable it stands for. Rename it in `.env` at your next change.

The filter field above the list keeps the variables whose name or description contains the words you type.

## Secrets and credentials

The server never sends these values to the page:

- secrets (keys, passwords, `JWT_SECRET`, `AWS_SECRET_ACCESS_KEY`, `SMTP_PASSWORD`, ...), whether set in the file or entered on a page: the line says **Set** or **Not set**;
- addresses that carry a user and a password (`DATABASE_URL`) and the identifier of the storage key (`AWS_ACCESS_KEY_ID`): **Set** or **Not set** as well;
- in any other value, everything of an address but its origin (scheme, host and port): no user, password, path or query, where a key or a signature may sit. An address the page cannot show that way (with a user, or without a scheme and with an `@`) is replaced by `***`. An e-mail address or a sender (`Name <address>`) stays as written.

Variables Kadratis does not know are never listed, whatever the environment of the server holds.

## What is not on the page

Some variables are read outside the API, and the page does not list them: the port and upstream of the web container (`KANAP_WEB_PORT`, `KANAP_API_UPSTREAM`), the version Compose starts (`KANAP_VERSION`), the variables of Node.js (`NODE_ENV`, `NODE_EXTRA_CA_CERTS`), and the variables of development and tests. They are described in [Configuration](configuration.md).

## Change a value

Edit `.env`, then recreate the API container:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

The page shows the new values and the new start date once the API has started again. To set a value on a page of Kadratis instead, remove its line from `.env` and run the same command.
