# On-premise configuration

This guide covers the environment variables of an on-premise installation. [Configuration reference](configuration-reference.md) lists every variable, with its default and when a change applies.
A full template is available at `infra/.env.onprem.example`. Copy it to `.env` in the repository root and make it readable by its owner only (`chmod 600 .env`): it holds every secret of the installation.

A change to `.env` takes effect when the API container is created again. Run this after every change:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml up -d api
```

`docker compose -f infra/compose.onprem.yml restart api` keeps the old values.

**Administration → Installation → Configuration file** shows the values the API read at start and where each one comes from, secrets masked ([Configuration file](configuration-file.md)).

## Required: deployment mode

| Variable | Description | Example |
|----------|-------------|---------|
| `DEPLOYMENT_MODE` | **Must be `single-tenant`** for on-premise deployments | `single-tenant` |

Write `single-tenant` or `multi-tenant`. Leave the variable unset for multi-tenant, the cloud default. Any other value, including a misspelling such as `single_tenant`, stops the API at start. The message names the accepted values.

## Optional: tenant identity

| Variable              | Required | Default           | Description                                                     |
| --------------------- | -------- | ----------------- | --------------------------------------------------------------- |
| `DEFAULT_TENANT_SLUG` | No       | `default`         | Internal identifier for the tenant (URL-safe, lowercase)        |
| `DEFAULT_TENANT_NAME` | No       | `My Organization` | The initial workspace name, shown in the header, the browser tab and e-mails ([where it appears](../branding.md#where-the-workspace-name-appears)) |
| `DEFAULT_TENANT_LANGUAGE` | No | `en` | The language of the analytics dimensions the workspace starts with: `en`, `fr`, `de` or `es` |

On first boot, Kadratis creates a tenant using these values. The defaults work for most deployments. A new installation also receives the default IFRS chart of accounts, set as its default and consolidation chart (upgrading an existing installation does not add it).

Set them before the first start:

- Changing `DEFAULT_TENANT_SLUG` later makes Kadratis create a second, empty workspace and serve that one. The first workspace stays in the database, out of reach.
- Changing `DEFAULT_TENANT_NAME` later has no effect. An administrator changes the workspace name in **Administration → Branding**. The workspace address stays as it is.
- Changing `DEFAULT_TENANT_LANGUAGE` later has no effect: the dimensions keep their names. You can rename them in **Master data > Analytics dimensions**.

To give Kadratis the look of your organization, set its name, logo and colors in **Administration → Branding**.

## Required: admin credentials

| Variable | Description | Example |
|----------|-------------|---------|
| `ADMIN_EMAIL` | Email of the first administrator account | `admin@company.com` |
| `ADMIN_PASSWORD` | Password of the first administrator account. Use a value of your own, 12 characters or more (see below) | `ChangeMe123!` |
| `JWT_SECRET` | Signing key for sign-in tokens. Generate it with `openssl rand -hex 32` (32 characters or more) | 64 hex chars |
| `APP_BASE_URL` | The exact address users open Kadratis at: scheme, host and port when it is not standard (used in every link Kadratis sends) | `https://kadratis.company.com` |
| `CORS_ORIGINS` | The exact address users open Kadratis at, comma-separated if there are several (browser origins allowed to call the API) | `https://kadratis.company.com` |

**Choose the administrator password.** The example value in the table is a published one. Replace it with a value of your own, 12 characters or more, for example the output of `openssl rand -base64 18`. An example value or a shorter one makes the API print a `[SECURITY]` warning at each start until the account's password is changed. A `JWT_SECRET` shorter than 32 characters, or copied from an example, prints a `[SECURITY]` warning too.

**The administrator account is created once.** Kadratis reads `ADMIN_EMAIL` and `ADMIN_PASSWORD` at the first start and creates the account. Afterwards:

- Changing either variable changes nothing while an active administrator exists. Change the password in **My account** → **Security**, or with **Forgot password** on the sign-in page when email is set up.
- If no active administrator remains (all disabled, or none holds the Administrator role), the next start restores the `ADMIN_EMAIL` account as an enabled administrator. Its existing password stays as it is. If the account does not exist, it is created with `ADMIN_PASSWORD`.
- If `ADMIN_EMAIL` or `ADMIN_PASSWORD` is empty, no account is created and the log says nothing about it.

**Application address (`APP_BASE_URL`).** Password reset and invitation emails, notification emails, the Microsoft Entra sign-in redirect and the links in exports all start from `APP_BASE_URL`. Write the address exactly as users type it, with the port when it is not 443 for HTTPS or 80 for HTTP (for example `https://kadratis.company.com:8443`). Kadratis does not read the `Host` or `X-Forwarded-Host` headers of a request to build these links, except on a local development machine (`APP_ENV=development`). Without `APP_BASE_URL`:

- password reset, invitation and Microsoft Entra sign-in answer "application URL is not configured: set APP_BASE_URL";
- the scheduled reminders are skipped, with one line in the API log.

**Allowed browser origins (`CORS_ORIGINS`).** `CORS_ORIGINS` controls which web addresses may call the API from a browser. Enter the exact address: scheme, host and port when it is not standard.

```bash
# Same address as APP_BASE_URL
CORS_ORIGINS=https://kadratis.company.com
```

Kadratis also accepts, without any entry in `CORS_ORIGINS`:

- the application address (`APP_BASE_URL`);
- the address of the request itself: the host and port of the browser's address equal the `Host` header that reaches Kadratis. When your reverse proxy forwards `Host` without the port, the same host name on any port counts, unless `APP_ENV=production`. In production, add the exact address with its port to `CORS_ORIGINS`.

A request from any other address receives a 403 answer and the API logs one `[CORS] Rejected origin` line per address and per minute. Session refresh and sign-out requests follow the same rule: a refresh or sign-out sent from an address that is not allowed is refused with 403.

A pattern such as `https://*.company.com` works on a single-tenant installation and allows every address that matches it. The API prints a warning at start: replace the pattern with the exact address.

If `CORS_ORIGINS` and the application address (`APP_BASE_URL`) are both missing and `APP_ENV` is not set, every origin is allowed, and the API prints a start-up warning. Set both: `APP_ENV=production` makes them required.

## Optional: run mode (`APP_ENV`)

| Variable | Description | Default |
|----------|-------------|---------|
| `APP_ENV` | Run mode of the API: `production`, `development` or unset | *unset* |

`APP_ENV` has three states:

| State | Values | What changes |
|-------|--------|--------------|
| Production | `production`, `prod` | The API refuses to start without `APP_BASE_URL` and `CORS_ORIGINS`. The session cookie is always marked Secure, so it only works over HTTPS. |
| Development | `development`, `dev`, `local`, `test` | Workstation conveniences: links can follow a local development host, every origin is allowed when `CORS_ORIGINS` is empty, and `PLATFORM_ADMIN_EMAILS=*` is accepted. Do not use it on a server. |
| Unspecified | any other value, or no `APP_ENV` | The same link and origin rules as production. A missing `APP_BASE_URL` or `CORS_ORIGINS` produces a start-up warning and the API still starts. The session cookie follows the request: Secure when the request arrives over HTTPS. |

Set `APP_ENV=production` when users reach Kadratis over HTTPS, which is the documented setup. If `NODE_ENV` is set and `APP_ENV` is not, Kadratis reads `NODE_ENV` instead.

**Start-up checks.** The API refuses to start if `DEPLOYMENT_MODE` is any value other than `single-tenant`, `multi-tenant` or unset, if `JWT_SECRET` or `DATABASE_URL` is missing or empty, and, with `APP_ENV=production`, if `APP_BASE_URL` or `CORS_ORIGINS` is missing. Before any migration, it also checks the PostgreSQL role from `DATABASE_URL`. A dedicated role with `SUPERUSER` or `BYPASSRLS` is changed to `NOSUPERUSER NOBYPASSRLS` first. A protected role such as `postgres` with either attribute stops the start-up, and no migration runs (see "Required: database" below).

## What the API log shows at start

Read the API log after every start and after every change to `.env`:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml logs --no-log-prefix api | grep -E '^\[(entrypoint|VERSION|ENV|CONFIG|SECRETS|RATE-LIMIT|CORS|DB|on-prem|SECURITY|DATA-ACCESS|markdown|cluster|shutdown)\]|WARN|ERROR|successfully started|Email transport'
```

The filter keeps the lines below and leaves out the framework details. Without it, `docker compose -f infra/compose.onprem.yml logs api` shows everything. On [Kubernetes](installation-kubernetes.md), the lines of the migrations (`[entrypoint] Migrations complete ...`) are in the log of the `migrate` container (`kubectl -n kadratis logs deployment/kadratis-api -c migrate`), the other lines in the log of the `api` container (`-c api`).

**Order.** The lines that Kadratis writes itself (`[entrypoint]`, `[VERSION]`, `[ENV]`, `[SECRETS]`, `[RATE-LIMIT]`, `[CORS]`, `[DB]`, `[on-prem]`, `[SECURITY]`, `[DATA-ACCESS]`, `[markdown]`) come first. The framework lines (`Starting Nest application...`, email, scheduled jobs, `Nest application successfully started`) follow. The `[DB] pool budget` line comes last. With `API_WORKERS` above 1, `[cluster]` lines name the API processes, and the framework lines appear once per process. At a stop, `[shutdown]` lines tell how the requests in progress ended.

**A clean first start** of the [installation example](installation-example.md#7-pull-and-start) shows these lines, in this order (the first `[SECRETS]` line is shortened here):

```
[entrypoint] Initializing DB (attempt 1/30) ...
[entrypoint] DB initialized. Running migrations...
[entrypoint] Migrations complete (394 executed).
[VERSION] Kadratis 26.10.8
[ENV] run mode: production
[SECRETS] token families: password-reset=derived-key provisioning=jwt-secret entra-state=derived-key (...)
[SECRETS] Access tokens must carry purpose="access" (legacy untyped access tokens: refused)
[RATE-LIMIT] Client address: taken from X-Forwarded-For behind 1 trusted proxy (RATE_LIMIT_TRUST_PROXY=true)
[CORS] Configured 1 origin pattern(s)
[DB] Connected as PostgreSQL role "kanap" with native RLS enforcement
[on-prem] Default chart of accounts created
[on-prem] Created tenant 'default'
[on-prem] Created administrator account admin@example.internal: the workspace had no active administrator
[on-prem] Created default subscription (On-Prem)
[DATA-ACCESS] data-scoped access not installed (no kanap_data_limited role): nobody can be limited
[markdown] Text processing workers ready
... WARN [EmailService] No outbound email transport configured; email sending is disabled.
... Nest application successfully started
[DB] pool budget: 1 process × 20 connections = 20 of 87 usable (...)
```

The block leaves out the migration lines: on a new installation, a few hundred lines that start with `[Migration]` or `[migration:` follow `Running migrations...`. A few of them start with the number of their migration instead, for example `[1854170000000] ...` or `[migration 1854350000000] ...`. They are informational. On a new database some of them report changes to built-in reference data or name a tenant id that is not yours: Kadratis keeps a system tenant for platform features. They need no action. `...` stands for the `[Nest]` prefix with the process id and the time, and for the source in brackets (for example `LOG [NestApplication]`). Some of these lines end with a duration such as `+0ms`. The last line of the filtered output is `[DB] pool budget ...`. Log output saved to a file can contain colour codes such as `[33m`.

The `[DATA-ACCESS]` line is normal when nobody is limited to part of the data. After the optional step of [Data-scoped access](installation.md#optional-data-scoped-access), it reads `data-scoped access available`. A line that reads `data-scoped access unavailable, missing: ...` means the step is incomplete: run it again, then restart the API. Limited people are refused until then.

The number of migrations changes from version to version. On later starts it is `0 executed` (or the number of new migrations after an upgrade), and the four `[on-prem]` creation lines give way to `Administrator account ... left unchanged`. The email line depends on your settings: with an email transport it reads `LOG [EmailService] Email transport selected: ...` instead of the warning.

**Lines to know.**

| Line | Meaning |
|------|---------|
| `[entrypoint] Migrations complete (N executed).` | The database is up to date. N is the number of migrations that ran at this start. |
| `[VERSION] Kadratis <version>` | Informational. The version the API runs, the same as the `version` field of `/api/config/public`. |
| `[entrypoint] DB not ready (attempt N): ... Retrying in 2000ms...` | The API cannot reach the database. It tries 30 times, 2 seconds apart, then stops with `[entrypoint] DB not ready after 30 attempts: ...`. Check `DATABASE_URL`, the PostgreSQL rules and `sslmode` (see [Required: database](#required-database)). |
| `[entrypoint] DATABASE_URL resolves to ... PostgreSQL role ...`, then `[entrypoint] No migration ran.` | The application role has `SUPERUSER` or `BYPASSRLS` and Kadratis could not remove them. Start-up stopped before the migrations. Follow the message (see the role rules in [Required: database](#required-database)). |
| `[startup] DATABASE_URL resolves to ... PostgreSQL role "..." with ...`, then the API exits with code `1` | The application role has `SUPERUSER` or `BYPASSRLS` (`\du` in `psql` lists the attributes), and with `SKIP_MIGRATIONS=true` nothing removed them before the API. Have a PostgreSQL superuser run the `ALTER ROLE ... NOSUPERUSER NOBYPASSRLS` command the message gives, or run the migration step, which removes them from a role that has `SUPERUSER`: a role with `BYPASSRLS` alone cannot remove it itself. For `postgres` or another cluster-admin role, use a dedicated application role. |
| `[entrypoint] A migration failed, not retried: ...` | The lines after it give PostgreSQL's explanation when it has one (`[entrypoint] Detail: ...`, `[entrypoint] Hint: ...`) and the SQL statement that failed (`[entrypoint] Failed statement: ...`). The pending migrations were rolled back: none of them is applied. Fix the cause or deploy the previous version. |
| `[ENV] run mode: ...` | Always printed. Shows the mode the API runs in: `development`, `production` or `unspecified`. |
| `[ENV] APP_ENV is not set: production rules apply to links, browser origins and platform administration. Set APP_ENV=production (or development on a workstation).` | Printed in unspecified mode (the message shows the value when `APP_ENV` is set to something else). Set `APP_ENV=production` if users reach Kadratis over HTTPS. |
| `[CONFIG] APP_BASE_URL is not set: ...` | Password reset and invitation emails, notification links and sign-in redirects are refused. Set `APP_BASE_URL`. |
| `[CONFIG] APP_BASE_URL is not a valid http(s) address: ...` | The value is not a web address. Write it with `https://` or `http://`. |
| `[SECRETS] token families: ...` and `[SECRETS] Access tokens must carry purpose="access" ...` | Informational. They say where each signing key comes from (never its value). Nothing to do. |
| `[RATE-LIMIT] Client address: ... (RATE_LIMIT_TRUST_PROXY=true)` | Informational. Shows how Kadratis finds the client address. |
| `[RATE-LIMIT] Client address: ... (RATE_LIMIT_TRUST_PROXY not set, single-tenant default; ...)` | A warning. `RATE_LIMIT_TRUST_PROXY` is not set. Set it (see [Optional: advanced](#optional-advanced)). |
| `[CORS] Configured N origin pattern(s)` | Informational. N is the number of entries in `CORS_ORIGINS`. |
| `[CORS] CORS_ORIGINS is not set: browsers are allowed only from APP_BASE_URL and from the address of each request. ...` | Set `CORS_ORIGINS` to the exact address users open. |
| `[CORS] CORS_ORIGINS and APP_BASE_URL are not set: browsers are allowed from every origin. ...` | Set both. Only the configured addresses are then allowed. |
| `[CORS] CORS_ORIGINS entry ... is a pattern: it allows every address that matches it. ...` | Replace the pattern with the exact address. |
| `[DB] Connected as PostgreSQL role "kanap" with native RLS enforcement` | Informational. The API uses the application role. |
| `[on-prem] Default chart of accounts created`, `[on-prem] Created tenant '...'`, `[on-prem] Created administrator account ...`, `[on-prem] Created default subscription (On-Prem)` | First start only. |
| `[on-prem] Administrator account ... left unchanged: the workspace has an active administrator` | Later starts. Nothing to do. |
| `[on-prem] Restored ... as an enabled administrator: the workspace had no active administrator (password unchanged)` | A warning. No active administrator was left, so Kadratis restored the `ADMIN_EMAIL` account. |
| `[SECURITY] JWT_SECRET is shorter than 32 characters. ...` | Set a longer random value (`openssl rand -hex 32`) and recreate the API: everyone signs in again and pending password reset links stop working. |
| `[SECURITY] JWT_SECRET is an example value from the documentation. ...` | Set a random value of your own (`openssl rand -hex 32`) and recreate the API: everyone signs in again and pending password reset links stop working. |
| `[SECURITY] The account of ADMIN_EMAIL still has the password from ADMIN_PASSWORD, which is an example value from the documentation or shorter than 12 characters. ...` | Change the administrator's password in the application, or follow [Password reset](operations.md#password-reset). The line stops once the password is changed. |
| `[markdown] Text processing workers ready` | Informational. The API can save formatted texts (descriptions, comments). When the line reads `the text processing workers could not start` instead, the API refuses to save formatted texts and tries again every few seconds: the lines above it give the reason. |
| `LOG [EmailService] Email transport selected: smtp (<host>:<port>, secure=false)` | Email is on, through the SMTP relay shown. `secure=true` means implicit TLS (`SMTP_SECURE`). With Resend the line ends with `selected: resend`. To test it, see [Test the email](#test-the-email). |
| `WARN [EmailService] No outbound email transport configured; email sending is disabled.` | No email transport is set. Invitations, password reset and notifications send nothing. See [Optional: email via SMTP](#optional-email-via-smtp-single-tenant-on-premise-only). |
| `[DB] pool budget: ...` | Informational. A `pool budget exceeded` warning means `API_WORKERS` × `DB_POOL_MAX` is too high for PostgreSQL's `max_connections`. |

## Upgrading an installation from before version 26.10.1

The first official version, 26.10.1, changes how Kadratis builds links and which browser origins it accepts. Before you upgrade an older installation, check your `.env` file:

1. Set `APP_BASE_URL` to the exact address users open (scheme, host and port when it is not standard). It is the only source of the links in emails, sign-in redirects and exports. The request headers no longer change them. Without it, password reset, invitation and Microsoft Entra sign-in stop working, and scheduled reminders are skipped.
2. Put that exact address in `CORS_ORIGINS`, in place of any pattern. If your proxy does not keep the `Host` header, or if the address uses a non-standard port, the exact origin with its port is required.
3. Set `APP_ENV=production` only if users reach Kadratis over HTTPS. The session cookie then always carries the Secure attribute and the API refuses to start without `APP_BASE_URL` and `CORS_ORIGINS`.
4. After the upgrade, read the `[ENV]`, `[CONFIG]` and `[CORS]` lines in the API log and fix each warning.
5. Session refresh and sign-out requests from an address that is not allowed now receive 403, and `PLATFORM_ADMIN_EMAILS=*` is only accepted when `APP_ENV` is a development value.

Other visible changes:

- If `APP_BASE_URL` starts with `app.`, Microsoft Entra sign-in and knowledge links use the address exactly as configured.
- With neither `CORS_ORIGINS` nor an application address, and `APP_ENV` unset, nothing changes: every origin stays allowed and the API prints a warning.
- Without `CORS_ORIGINS` but with an application address, outside development, only the application address and the address of the request are allowed (before: every origin).
- The test weekly review email returns an error when no application address is configured.

## Required: database

| Variable | Description | Example |
|----------|-------------|---------|
| `DATABASE_URL` | PostgreSQL connection string | `postgres://kanap:<password>@host.docker.internal:5432/kanap?sslmode=disable` |

**Database requirements:**

- PostgreSQL 16 or higher (16 and 18 are tested)
- Extensions: `citext`, `pgcrypto`, `uuid-ossp`, `pg_trgm`, `unaccent`. On PostgreSQL 16 all five are trusted extensions: the migrations create them when the application role owns the database or has the `CREATE` right on it. Otherwise, create them beforehand with a role that may. A managed PostgreSQL service may list the extensions it allows: allow these five first.
- User needs CREATE TABLE / ALTER TABLE permissions for migrations
- Recommended: dedicated database
- `DATABASE_URL` must use a dedicated application role
- Recommended: create the app role as `NOSUPERUSER NOBYPASSRLS` from the start

**Database setup (example):**

```sql
-- 1. Create database and dedicated app role
--    (ALL PRIVILEGES includes CREATE: the migrations create the extensions)
CREATE DATABASE kanap;
CREATE USER kanap WITH PASSWORD '<password>' NOSUPERUSER NOBYPASSRLS;
GRANT ALL PRIVILEGES ON DATABASE kanap TO kanap;

-- 2. Connect to kanap database and grant schema permissions (for migrations)
\c kanap
GRANT ALL ON SCHEMA public TO kanap;
```

At every start, before the migrations, Kadratis changes the application role to `NOSUPERUSER NOBYPASSRLS` when it has, or gets back, either attribute. If `DATABASE_URL` points to a protected cluster-admin role (`postgres`, a name starting with `pg_`, or the role that created the cluster) with either attribute, start-up stops before the migrations and you must switch to a dedicated app role. If PostgreSQL refuses the change, for example for a `BYPASSRLS` role that is not a superuser, start-up also stops before the migrations. The log then gives the `ALTER ROLE "<role>" NOSUPERUSER NOBYPASSRLS` command to run as a PostgreSQL superuser.

**The password in the URL.** The password is part of the URL. A password that contains `@ : / # ?` or `%` breaks the URL unless you percent-encode those characters. Generate the password with `openssl rand -hex 24` instead: letters and digits need no encoding. The same applies to every secret you place in a URL.

**Encryption of the connection (`sslmode`).** The end of the URL says how the API talks to PostgreSQL:

| Value | Use it when |
|-------|-------------|
| `sslmode=disable` | PostgreSQL runs on the same server as Kadratis (the installation example). The traffic stays on the server. |
| `sslmode=require` | PostgreSQL is a separate server or a managed service whose certificate comes from a public authority. The API checks the certificate. |
| `sslmode=no-verify` | The connection is encrypted but the API does not check the certificate. Use it for a private or self-signed certificate. |

`require` checks the certificate completely. A server with a private or self-signed certificate then makes the API fail to start: it tries 30 times and stops. When your company's authority signed that certificate, make the API trust the authority (see [Certificates from an internal authority](#optional-certificates-from-an-internal-authority)) and keep `require`. Otherwise use `no-verify`. Without any `sslmode` the connection is not encrypted.

## Required: storage

| Variable | Description | Example |
|----------|-------------|---------|
| `S3_ENDPOINT` | S3-compatible endpoint | `https://s3.amazonaws.com` |
| `S3_BUCKET` | Bucket name (must exist) | `kanap-files` |
| `S3_REGION` | Region | `us-east-1` |
| `AWS_ACCESS_KEY_ID` | Access key | `AKIA...` |
| `AWS_SECRET_ACCESS_KEY` | Secret key | `secret` |
| `S3_FORCE_PATH_STYLE` | `true` for RustFS, MinIO, Garage and most self-hosted stores; `false` for AWS S3 and Cloudflare R2 | `false` |

**Region.** Without `S3_REGION`, Kadratis uses `nbg1`. Use `us-east-1` with RustFS. A provider can require its own region (the one it shows in its console). With Garage the region must be the one set in its configuration. A wrong region produces errors such as "Authorization header malformed".

**Bucket requirements:**

- Create the bucket before starting Kadratis (it is not created automatically). A missing `S3_BUCKET` is named in a `[CONFIG]` warning at start. A bucket that does not exist in the store still shows at the first upload or download.
- Kadratis calls `PutObject`, `GetObject`, `HeadObject`, `DeleteObject` and `ListObjectsV2`, all on that one bucket. It builds no presigned link. The matching permissions are `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` and `s3:ListBucket`.

**Encryption at rest.** Kadratis asks the store to encrypt every upload (server-side encryption `AES256`). A store that does not support it makes the API write the warning `PutObject fallback used: provider rejected explicit SSE header; upload retried without SSE request header` and keep the file as sent. RustFS accepts the request when `RUSTFS_SSE_S3_MASTER_KEY` is set, which the [installation example](installation-example.md#5-object-storage-rustfs) does. Keep that key with your configuration backup: files encrypted with it cannot be read without it.

Kadratis uses the AWS SDK v3 S3 client; any provider with S3-compatible behavior is supported.

**Compatible stores:**

- RustFS (`S3_ENDPOINT=http://host.docker.internal:9000`, `S3_FORCE_PATH_STYLE=true`), used in the installation example
- AWS S3 (`S3_ENDPOINT=https://s3.amazonaws.com`, `S3_FORCE_PATH_STYLE=false`)
- Cloudflare R2 (`https://<account>.r2.cloudflarestorage.com`)
- Hetzner Object Storage (`https://<region>.your-objectstorage.com`)
- Garage (`S3_FORCE_PATH_STYLE=true`, region as set in its configuration)
- An existing MinIO (`S3_FORCE_PATH_STYLE=true`). MinIO no longer publishes new downloads or images, so new installations use another store. An installation that already runs MinIO keeps working with Kadratis: nothing to change.

## Optional: email via Resend

You can set Resend on the [Email](../email.md) page (**Administration → Installation → Email**) instead of the file. As soon as the file sets one of the two variables below, the page shows the Resend settings locked and the file chooses the provider.

| Variable | Description | Example |
|----------|-------------|---------|
| `RESEND_API_KEY` | Resend API key | `re_xxxxx` |
| `RESEND_FROM_EMAIL` | From address. Set it to an address your Resend account may send as: without it, mail is sent from a Kadratis address. | `Kadratis <noreply@company.com>` |

If not configured, Kadratis can still send email through SMTP in single-tenant deployments. If neither Resend nor SMTP is configured, in the file or on the Email page, email features are disabled, including user invitations and password reset. See [Password reset](operations.md#password-reset) for the fallback.

## Optional: email via SMTP (single-tenant / on-premise only)

SMTP is supported only in `DEPLOYMENT_MODE=single-tenant`. Multi-tenant/cloud deployments continue to use Resend.

You can set the SMTP server on the [Email](../email.md) page (**Administration → Installation → Email**) instead of the file, with no restart. As soon as the file sets one of the variables below, the page shows the whole SMTP server locked and the file chooses the provider. A password entered on the page needs `SETTINGS_ENCRYPTION_SECRET` (see [Optional: AI features](#optional-ai-features)).

| Variable        | Description                          | Example                       |
| --------------- | ------------------------------------ | ----------------------------- |
| `SMTP_HOST`     | SMTP server hostname                 | `smtp.company.com`            |
| `SMTP_PORT`     | SMTP port                            | `587`                         |
| `SMTP_USER`     | SMTP username                        | `kanap`                       |
| `SMTP_PASSWORD` | SMTP password                        | `secret`                      |
| `SMTP_FROM`     | From address                         | `Kadratis <noreply@company.com>` |
| `SMTP_SECURE`   | `true` for implicit TLS (465), `false` for STARTTLS/plain connect (587/25) | `false` |

Notes:

- `SMTP_HOST` and `SMTP_FROM` are both required. With only one of them, SMTP stays off.
- `SMTP_USER` and `SMTP_PASSWORD` go together: set both, or leave both unset for relays that trust the source host/IP. Setting only one stops the API from starting.
- If `SMTP_SECURE` is unset, Kadratis defaults to `true` for port `465` and `false` otherwise.
- If the file configures both SMTP and Resend in single-tenant mode, SMTP takes precedence. On the Email page, **Send through** chooses.
- `SMTP_FROM` should be an address your SMTP server is allowed to send as.
- A relay on the Kadratis server itself: set `SMTP_HOST=host.docker.internal`, which is how the API container reaches the server. The relay must listen on the Docker bridge address (`172.17.0.1` by default). A relay installed on the server also needs a firewall rule that allows its port from the Docker networks (see the command below). A relay run as a Docker container with a published port needs none.
- The address `172.17.0.1` exists only once Docker runs. A relay installed on the server that listens on it must start after Docker, as the storage does in the [installation example](installation-example.md#5-object-storage-rustfs). With systemd, create the file `/etc/systemd/system/<relay service>.service.d/override.conf` (the name of the relay's service in place of `<relay service>`) with two lines, `[Unit]` then `After=docker.service`, and run `sudo systemctl daemon-reload`.
- A relay whose TLS certificate comes from your company's authority needs that authority: see [Certificates from an internal authority](#optional-certificates-from-an-internal-authority).
- If mail is sent outside your network, configure SPF, DKIM, and DMARC on the sender domain through your mail administrator or provider.

**Common SMTP profiles**

Internal relay without authentication:

```env
SMTP_HOST=mail.company.local
SMTP_PORT=25
SMTP_SECURE=false
SMTP_FROM=Kadratis <noreply@company.com>
```

Authenticated relay or provider:

```env
SMTP_HOST=smtp.company.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=noreply@company.com
SMTP_PASSWORD=secret
SMTP_FROM=Kadratis <noreply@company.com>
```

Microsoft 365 SMTP submission:

```env
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=noreply@company.com
SMTP_PASSWORD=secret
SMTP_FROM=Kadratis <noreply@company.com>
```

Use the Microsoft 365 profile only if SMTP AUTH is allowed for the mailbox and tenant.

**A relay on the Kadratis server.** Allow the API container to reach it. Set the port of your relay in the first line:

```bash
SMTP_PORT=25   # the SMTP_PORT of .env
sudo ufw allow from 172.16.0.0/12 to any port "$SMTP_PORT" proto tcp
```

This rule is for a relay installed on the server. A relay that runs in a Docker container with a published port needs no rule: Docker publishes its ports outside of `ufw`.

### Test the email

After a change to the email variables of the file, recreate the API (`docker compose -f infra/compose.onprem.yml up -d api`). The API log then shows `Email transport selected` (see [What the API log shows at start](#what-the-api-log-shows-at-start)). A change made on the Email page applies at once.

To send a test message, open **Administration → Installation → Email** and choose **Test** on the card of your provider. Kadratis sends one message to your own sign-in address, with the values on the card, and says on the card why a failure happened. See [Testing](../email.md#testing).

When an invitation or a password reset fails to send, the message does not arrive and the API log has an `ERROR` line with the reason. For a relay whose certificate the API does not trust, the reason is `unable to verify the first certificate` (or `self-signed certificate`) and the code is `ESOCKET`. The API does not trust the authority that signed the relay's certificate: see [Certificates from an internal authority](#optional-certificates-from-an-internal-authority). Installing the authority on the server itself does not change the container.

## Optional: certificates from an internal authority

The API checks the certificate of every server it reaches over TLS. Your SMTP relay, a PostgreSQL server with `sslmode=require` or an S3 store over HTTPS may use a certificate signed by your company's own authority. The API then refuses the connection until it trusts that authority. Give it the certificate of the authority, as a PEM file:

```bash
cd /opt/kanap
cp /path/to/company-ca.pem infra/certs/company-ca.pem
chmod 644 infra/certs/company-ca.pem
echo 'NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem' >> .env
docker compose -f infra/compose.onprem.yml up -d api
```

- The file holds the root authority, followed by the intermediate authorities when your servers do not send them. Put certificates only, no private key.
- Mode `644` lets the API read the file. The certificate of an authority is public.
- Git ignores the files of `infra/certs/`, so an upgrade leaves them in place.
- Your authority is added to the public ones: connections to public services keep working.

Check that the API reads the file:

```bash
cd /opt/kanap
docker compose -f infra/compose.onprem.yml exec -T api node -e 'require("tls").createSecureContext()' </dev/null
```

The command prints nothing when all is well. A line that starts with `Warning: Ignoring extra certs from` means the API cannot read the file: check the path in `.env`, the file name and its mode. The API log shows the same line after its first TLS connection.

## Optional: Entra SSO

See the dedicated guide: [Microsoft Entra SSO](sso-entra.md).

It covers the app registration, the delegated and application permissions, and the daily directory sync that refreshes user attributes and disables accounts removed from the directory. The variables are `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_AUTHORITY` and `ENTRA_REDIRECT_URI`; all four are needed. They can also be entered on **Administration → Authentication**, and the file wins over the page. When the file sets some of them but not all, the API names the missing ones in a `[CONFIG]` warning at start. Without `ENTRA_REDIRECT_URI`, the redirect URI is `APP_BASE_URL` followed by `/api/auth/entra/callback`. The API needs outbound access to `login.microsoftonline.com` and `graph.microsoft.com`.

## Optional: OpenID Connect SSO

See the dedicated guide: [OpenID Connect SSO](sso-openid-connect.md).

People sign in with your own OpenID Connect server, such as Keycloak. Everything is set on **Administration → Authentication**: no variable is specific to it. The installation needs three things:

- `APP_BASE_URL`, from which the return address is built.
- `SETTINGS_ENCRYPTION_SECRET`, which encrypts the client secret. Generate it with `openssl rand -hex 32`.
- Outbound access from the API to your server over HTTPS. When an internal authority signs its certificate, add that authority as described in [Certificates from an internal authority](#optional-certificates-from-an-internal-authority).

## Optional: AI features

All AI features are off by default on an on-premise installation. Three switches turn them on, and one secret lets Kadratis store the keys of your AI provider.

| Variable | Description | Default |
|----------|-------------|---------|
| `AI_CHAT_ENABLED` | Turns on the [Kad chat assistant](../ai-assistant.md) for the installation. | `false` |
| `AI_MCP_ENABLED` | Turns on the MCP server: API keys and connections without a key. See [Connecting AI assistants over MCP](#connecting-ai-assistants-over-mcp). | `false` |
| `AI_SETTINGS_ENABLED` | Opens **Administration → Artificial intelligence** (AI models, Kad settings) and the [agents](../agents-overview.md) to administrators. Without it nobody can set up a provider. | `false` |
| `SETTINGS_ENCRYPTION_SECRET` | Secret that encrypts the provider keys, connection tokens, SMTP password and Resend key you enter in Kadratis. Generate it with `openssl rand -hex 32`. Its former name, `AI_SETTINGS_ENCRYPTION_SECRET`, still works. | *unset* |

Notes:

- Without `SETTINGS_ENCRYPTION_SECRET`, Kadratis refuses to store a provider key ("AI secret storage is not configured on this instance"), an SMTP password or a Resend key. When keys are already stored, the API says so in its start-up log.
- Changing `SETTINGS_ENCRYPTION_SECRET` later makes the stored keys unreadable. Back it up with `.env`, and enter the keys again if you lose it.
- If your `.env` still uses `AI_SETTINGS_ENCRYPTION_SECRET`, keep it, or rename it with the same value. The API refuses to start when both names are set to different values.
- An on-premise installation has no model included: you add your own provider or model server under **Administration → Artificial intelligence → AI models**. See [AI models](../ai-models.md) and [Kad settings](../ai-settings.md). Each tenant also has its own switches there.
- The API needs outbound access to the provider you choose (see [Firewall rules](#firewall-rules)).

### Connecting AI assistants over MCP { #connecting-ai-assistants-over-mcp }

With `AI_MCP_ENABLED=true`, AI assistants read Kadratis data through its MCP server, at `https://<your-name>/api/ai/mcp`. Each tenant also switches MCP on under **Administration → Artificial intelligence → Kad**. Users connect in one of two ways, compared in [Connection or API key](../ai-settings.md#connection-or-api-key):

- **API key**: an administrator creates a key in Kadratis and the user pastes it into the client (Claude Code, Cursor, scripts). It needs nothing more than a client that reaches the server, over HTTPS or plain HTTP inside your network.
- **Connection (OAuth)**: Claude, Claude Desktop, Claude Code, ChatGPT or Grok signs in to Kadratis with the user's account, without a key. It needs the setup below.

**Reverse proxy.** Discovery for connections is served by the API under `/.well-known/oauth-`. The nginx example in the [installation guide](installation.md#reverse-proxy-example-nginx) routes it to the API:

```nginx
location ^~ /.well-known/oauth- {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_http_version 1.1;
    proxy_redirect off;
}
```

`proxy_pass` has no trailing slash: the path reaches the API unchanged. Keep the prefix exact, so that other `/.well-known/` addresses (certificate renewal, `security.txt`) stay where they are. With another proxy, apply the same rule, keep the `Host` header, and pass the `WWW-Authenticate` header of the API's answers through unchanged: it tells the client where to sign in.

**For every connection:**

- **HTTPS** with a certificate the client trusts. The sign-in exchange needs it, for Claude Code too.
- **Outbound HTTPS from the server to the application's host.** When a user connects an application, the API reads the application's public description from the address the application gives: `claude.ai` for Claude, Claude Desktop and Claude Code, `chatgpt.com` for ChatGPT, `grok.com` for Grok.

**For Claude, Claude Desktop, ChatGPT and Grok, in addition.** These applications call Kadratis from their provider's servers:

- The Kadratis address resolves in public DNS to an IPv4 address (an `A` record).
- The server accepts HTTPS from the provider's servers. For Claude, these are Anthropic's addresses, `160.79.104.0/21`. For ChatGPT and Grok, check the current addresses with OpenAI or xAI, or accept HTTPS from the internet.
- The address users enter answers directly, with no redirect to another host: Claude drops the credentials on a redirect.
- No web application firewall challenge or bot check on `/.well-known/oauth-*`, `/api/oauth/*` and `/api/ai/mcp`.

An instance that only your internal network can reach cannot be connected from Claude, Claude Desktop, ChatGPT or Grok.

To spare users the typing, share a link that opens Claude's **Add custom connector** dialog already filled in. Put your own server address at the end, URL-encoded (`:` becomes `%3A`, `/` becomes `%2F`):

```text
https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Kadratis&connectorUrl=https%3A%2F%2Fkadratis.company.com%2Fapi%2Fai%2Fmcp
```

Each user opens it, confirms, then signs in to Kadratis as described in [Connecting an MCP client](../ai-settings.md#connecting-an-mcp-client).

**Without exposure to the internet**, two ways still work:

- API keys, from any client that reaches the server.
- Claude Code over OAuth, when the user's computer reaches the server over HTTPS and the server reaches `claude.ai` over HTTPS. The sign-in returns to the user's own computer.

## Optional: vulnerabilities { #optional-vulnerabilities }

The [Vulnerabilities](../vulnerabilities.md) page, its email notifications, the vulnerability counts of the technologies, assets and applications, the **Vulnerabilities in your estate** dashboard tile and Kad's answers about vulnerabilities are off by default on-premise. When on, Kadratis reads three sources every 6 hours: the vulnerabilities published by the NVD (the US National Vulnerability Database), for the CPE products your technologies name, the CVE.org list, where publishers write the records of their own products, and the fixes announced by vendors, a public file signed by Kadratis that covers some products only. The same switch reads the exploitation signals: the CISA catalog of known exploited vulnerabilities, ENISA's European vulnerability database (the European catalog and the EUVD identifiers) and the daily EPSS scores.

| Variable | Description | Default |
|----------|-------------|---------|
| `VULNERABILITY_FEED_ENABLED` | Turns the vulnerabilities on. | `false` on-premise |
| `NVD_API_BASE_URL` | Address of a mirror of the NVD CVE API 2.0, when the server cannot reach the NVD. | `https://services.nvd.nist.gov/rest/json/cves/2.0` |
| `NVD_API_KEY` | Optional key that raises the request rate from 5 to 50 requests per 30 seconds, so the first reading finishes sooner. Request it free of charge on the [NVD website](https://nvd.nist.gov/developers/request-an-api-key). | *unset* |
| `KEV_FEED_URL` | Address of a mirror of the CISA catalog of known exploited vulnerabilities. The default is CISA's GitHub mirror, because `www.cisa.gov` refuses data-centre addresses. | `https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json` |
| `EPSS_FEED_URL` | Address of a mirror of the daily EPSS scores. EPSS is described at [FIRST](https://www.first.org/epss). | `https://epss.empiricalsecurity.com/epss_scores-current.csv.gz` |
| `EUVD_BASE_URL` | Address of a mirror of ENISA's European vulnerability database (the European catalog and the EUVD mapping). | `https://euvdservices.enisa.europa.eu` |
| `LINUX_PACKAGES_FEED_ENABLED` | Turns off the fixes of the packages of the Linux distributions on their own (`false`), while the other sources keep running. | The value of `VULNERABILITY_FEED_ENABLED` |
| `LINUX_PACKAGES_FEED_URL` | A mirror of the advisories and package lists of the Linux distributions: an http(s) address or the absolute path of a folder mounted in the `api` container. See [Linux packages from a mirror](#linux-packages-mirror). | *unset* |
| `KADRATIS_FEED_ENABLED` | Turns off the fixes announced by vendors on their own (`false`), while the other sources keep running. | The value of `VULNERABILITY_FEED_ENABLED` |
| `KADRATIS_FEED_URL` | Address of a mirror of the Kadratis advisories: the folder that serves `feed.json.gz` and `feed.json.gz.sig` as they are, without a `Content-Encoding` header. | `https://raw.githubusercontent.com/kanap-hq/kadratis-advisories/main/feed` |
| `CVE_LIST_FEED_ENABLED` | Turns the CVE.org list off on its own (`false`), while the other sources keep running. | The value of `VULNERABILITY_FEED_ENABLED` |
| `CVE_LIST_EXPORT_URL` | A mirror of the CVE.org list: an http(s) address or the absolute path of a file mounted in the `api` container. It names the zip of the full export of cvelistV5: the `*_all_CVEs_at_midnight.zip.zip` file of the GitHub releases, or the zip it contains. Kadratis reads the whole file again each time it changes, without daily changes in between. | *unset* |
| `CVE_LIST_RELEASES_URL` | Address of the GitHub releases API of the CVE.org list. Change it only behind a proxy that rewrites it. | `https://api.github.com/repos/CVEProject/cvelistV5/releases` |
| `CVE_LIST_DOWNLOAD_URL` | Address the release files are downloaded from. Change it only behind a proxy that rewrites it. | `https://github.com/CVEProject/cvelistV5/releases/download` |

Notes:

- The API needs outbound HTTPS, port 443, to `services.nvd.nist.gov`, `raw.githubusercontent.com`, `epss.empiricalsecurity.com` and `euvdservices.enisa.europa.eu`, or to your mirrors (see [Firewall rules](#firewall-rules)).
- For Linux servers whose inventory lists their packages, and for the containers of the applications, the API also reads the advisories of their distributions: outbound HTTPS, port 443, to `security-metadata.canonical.com` and `archive.ubuntu.com` (Ubuntu), `osv-vulnerabilities.storage.googleapis.com` (Debian, Red Hat, AlmaLinux, SUSE, Alpine), `deb.debian.org` (Debian) and `dl-cdn.alpinelinux.org` (Alpine). Without them or a [mirror](#linux-packages-mirror), the packages are not examined and the record of each server or application says so.
- Reading the advisories of Ubuntu takes memory for less than a minute a day: about 150 MB more in the API, and 65 MB for the `unxz` program it runs in the same container.
- An address that redirects the advisories or the package lists to another host is refused: `LINUX_PACKAGES_FEED_URL` names the final address of a mirror. An address with a user name and a password (`https://user:password@…`) is refused too, and the API says so when it starts.
- Without a mirror, the CVE.org list comes from the GitHub releases: the full export at the first reading (about 640 MB, read in about a minute), then the daily changes, from 0.5 to 13 MB a day. The API needs outbound HTTPS, port 443, to `api.github.com`, `github.com` and `release-assets.githubusercontent.com`.
- The CVE.org list takes about 700 MB more in the database. During the first reading, the `api` container needs about 1.4 GB of temporary disk space.
- A server without network access reads the list from a file: set `CVE_LIST_EXPORT_URL` to its path, and drop a new export there as often as you like. The data are as fresh as the last file dropped, and Kadratis shows the date of that file as the date of the reading.
- An empty mirror address keeps the default one. A source the server cannot reach leaves its columns as they are and is named in the summary of the task. The other sources continue.
- The email notifications also need email to be configured (Resend or SMTP).
- `VULNERABILITY_FEED_ENABLED`, `CVE_LIST_FEED_ENABLED`, `KADRATIS_FEED_ENABLED`, `LINUX_PACKAGES_FEED_ENABLED` and `NVD_API_KEY` can also be set on the [External feeds](../external-feeds.md) page, which applies them at once. A value set in this file wins and is shown locked there.
- Restart the API after changing these values in the file.

### Linux packages from a mirror { #linux-packages-mirror }

`LINUX_PACKAGES_FEED_URL` names a web server or a folder that holds the files below, each one under its host and its path. Copy only the files of the distributions and versions your servers and containers run.

| Distribution | Files |
|--------------|-------|
| Ubuntu | `security-metadata.canonical.com/osv/osv-all.tar.xz`, once for all versions |
| Each version of Ubuntu | `archive.ubuntu.com/ubuntu/dists/<name>/<part>/binary-amd64/Packages.xz`, eight files: `<name>` is the version (`noble` for 24.04), then the same with `-updates` (`noble-updates`), and `<part>` is `main`, `universe`, `restricted` and `multiverse` |
| Debian | `osv-vulnerabilities.storage.googleapis.com/Debian/all.zip`, once for all versions |
| Each version of Debian | `deb.debian.org/debian/dists/<name>/main/binary-amd64/Packages.xz` and `deb.debian.org/debian-security/dists/<name>-security/main/binary-amd64/Packages.xz` (`bookworm` for 12) |
| Red Hat | `osv-vulnerabilities.storage.googleapis.com/Red Hat/all.zip` |
| AlmaLinux | `osv-vulnerabilities.storage.googleapis.com/AlmaLinux/all.zip` |
| SUSE | `osv-vulnerabilities.storage.googleapis.com/SUSE/all.zip`, once for all versions |
| Alpine | `osv-vulnerabilities.storage.googleapis.com/Alpine/all.zip`, once for all versions |
| Each version of Alpine | `dl-cdn.alpinelinux.org/alpine/v<version>/main/x86_64/APKINDEX.tar.gz` and the same with `community` (`v3.22` for 3.22) |

On a computer with internet access, `wget -x -N` lays the files out this way and downloads again only those that changed:

```bash
wget -x -N https://osv-vulnerabilities.storage.googleapis.com/Debian/all.zip \
  https://deb.debian.org/debian/dists/bookworm/main/binary-amd64/Packages.xz \
  https://deb.debian.org/debian-security/dists/bookworm-security/main/binary-amd64/Packages.xz
```

A web address is asked once a day. The files of a folder are read at the next run of the `vulnerability-feed` task after they change, and the data are as fresh as the last files copied. A missing file is named on the [External feeds](../external-feeds.md) page.

Kadratis shows the date of the copied advisories (`Last-Modified` on a web server, the modification time in a folder) as the date of the reading, and warns when it is more than 14 days old. `wget -N` keeps the publisher's date, and some distributions, such as AlmaLinux and Alpine, can publish nothing for several days. A copy of the CVE.org list, which is published every day, warns after three days.

## Optional: technology catalog { #optional-technology-catalog }

Technologies adopted from the catalog follow its new versions, end of support dates and CPE identifiers (see [Versions from the catalog](../technologies.md#versions-from-the-catalog)). By default on-premise, each Kadratis version brings its own catalog: the adopted technologies receive what it adds at the first start of that version. Turn on the daily check to follow the publishers between two Kadratis versions.

| Variable | Description | Default |
|----------|-------------|---------|
| `TECHNOLOGY_CATALOG_SYNC_ENABLED` | Reads the versions and end of support dates of the catalog products your technologies come from on endoflife.date, every day. | `false` on-premise |
| `ENDOFLIFE_API_BASE_URL` | Address of a mirror of the endoflife.date API v1, when the server cannot reach endoflife.date. | `https://endoflife.date/api/v1` |

Notes:

- The API needs outbound HTTPS access to `endoflife.date`, or to your mirror (see [Firewall rules](#firewall-rules)).
- The daily check reads endoflife.date only. The products whose dates Kadratis reads on the publishers' pages are updated with each Kadratis version.
- Both modes go through the scheduled task **technology-catalog** (each day and at start). While that task is disabled in the scheduled tasks, nothing is brought up to date.
- A value changed in Kadratis, or a version deleted there, is never overwritten or brought back.
- `TECHNOLOGY_CATALOG_SYNC_ENABLED` can also be set on the [External feeds](../external-feeds.md) page, which applies it at once. A value set in this file wins and is shown locked there.
- Restart the API after changing these values in the file.

## Optional: Excel imports { #optional-excel-imports }

Every data import reads an Excel workbook (`.xlsx`) as well as a CSV file: the master data lists, the IT and portfolio registers, the budget file, the technology link files, data access and the chart of accounts. Kadratis reads the first sheet of a workbook, on the server, with the same columns and checks as a CSV file. See [CSV and Excel files](../csv-files.md).

| Variable | Description | Default |
|----------|-------------|---------|
| `IMPORT_XLSX` | Lets the imports read Excel workbooks. Set it to `false` to accept CSV files only. | `true` |

With `IMPORT_XLSX=false`, the import buttons read **Import CSV**, the import dialogs offer CSV files only, and a workbook is refused with a message that says how to save it as CSV. Exports in Excel and import templates are not affected. Restart the API after changing the value.

## Optional: advanced

| Variable | Description | Default |
|----------|-------------|---------|
| `RATE_LIMIT_TRUST_PROXY` | How Kadratis finds the client address for its sign-in and request limits. `true`: one reverse proxy sits in front of Kadratis and adds the client address to `X-Forwarded-For` (the nginx of this guide). `false`: nothing sits in front, the address of the connection is used. `1` to `3`: that many such proxies in a row. The web container of Kadratis does not count. | Unset on single-tenant means one trusted proxy, with a `[RATE-LIMIT]` warning at each start. Set it explicitly. |
| `RATE_LIMIT_ENABLED` | App-level rate limiting toggle | `true` |
| `JWT_ACCESS_TOKEN_TTL` | Access token lifetime: a number followed by `s`, `m`, `h` or `d`. Another format keeps the default (15 minutes), and the API names the value in a `[CONFIG]` warning at start. | `15m` |
| `JWT_REFRESH_TOKEN_TTL` | Inactivity before sign-out (the refresh token lifetime), same format. It can be set on the [Security](../security.md) page instead; a value here locks it there. Another format, `0` or a negative value is ignored, with a `[CONFIG]` warning at start: the value set on the page or the default (4 hours) applies. | `4h` |
| `PASSWORD_RESET_TTL` | Lifetime of a password reset link: a number of seconds or a duration such as `30m` or `2h`. It can be set on the [Security](../security.md) page instead; a value here locks it there. Another value, `0` or a negative one is ignored, with a `[CONFIG]` warning at start: the value set on the page or the default (1 hour) applies. | `1h` |
| `INVITE_LINK_TTL` | Lifetime of the link to set a password in an invitation e-mail: a number of seconds or a duration such as `72h` or `7d`. It can be set on the [Security](../security.md) page instead; a value here locks it there. Another value, `0` or a negative one is ignored, with a `[CONFIG]` warning at start: the value set on the page or the default (7 days) applies. | `7d` |
| `LOG_LEVEL` | `debug` or `verbose` adds the details of each scheduled job run to the log. Any other value changes nothing. | *unset* |
| `SKIP_MIGRATIONS` | `true` (or `1`, `yes`, `y`, `on`): neither the start-up script nor the API runs the database migrations. Use it only when the migrations run as a step of their own (see [Running the images yourself](#running-the-images-yourself)). The API still refuses a role with `SUPERUSER` or `BYPASSRLS`, without changing it. | `false` |
| `INTEGRATED_DOCS_AUTO_ROLLOUT` | Repairs, at start, the documents linked to requests and projects. Off on-premise unless you set it: `if-needed` runs the repair only when the counts differ, `always` at every start. | *off* |
| `APP_URL` | Multi-tenant (cloud) only. **Not needed on-premise**: `APP_BASE_URL` is used. | *unset* |
| `EMAIL_OVERRIDE` | Redirect all emails to this address (dev/QA only, **never in production**) | *unset* |

**Client address.** With the documented setup (nginx on the same server, API port bound to `127.0.0.1`), set `RATE_LIMIT_TRUST_PROXY=true`. The proxy must send `X-Forwarded-For`; the nginx example does. Set `false` when nothing sits in front of the API. Count only the proxies that add an address to `X-Forwarded-For`. The web container passes the header on as it received it, so it does not count: a proxy or an ingress in front of the web container counts as one proxy: `true`. Counting one proxy too many, or letting clients reach the web container without a proxy that sets `X-Forwarded-For`, lets a client choose the address under which its requests are counted and logged. A value too low gives every user the same address: the 60 password sign-in requests and the 120 session renewals per minute are then shared by everyone, and 5 failed attempts on one account block that account for everyone for 15 minutes.

## Optional: capacity and performance

The defaults suit a few dozen users. For more users at once, run several API processes and size the database connections.

| Variable | Description | Default |
|----------|-------------|---------|
| `API_WORKERS` | Number of API processes in the API container (1 to 16). A value that is not a whole number runs 1 process. A value above 16 runs 16. The API names that value in a `[CONFIG]` warning at start. With more than one, a request that computes no longer makes everyone else wait. | `1` |
| `DB_POOL_MAX` | Database connections per API process (2 at least: a lower value is raised to 2) | `20` |
| `SHUTDOWN_DRAIN_TIMEOUT_MS` | On stop or upgrade, how long the API lets requests in progress, the notifications they started, running background jobs and queued emails finish (milliseconds, at most 120000). With Docker Compose, the container is stopped after 30 s whatever happens. With the [Kubernetes chart](installation-kubernetes.md#probes-and-stops), the pod has 35 s with the default value, and a longer value lengthens that delay. | `20000` |
| `OPS_METRICS_TOKEN` | Enables `GET /api/ops/metrics` for your monitoring tool (24 characters or more, for example `openssl rand -hex 32`; a shorter value leaves it disabled and the API says so at start). See [Operations](operations.md#api-metrics-for-a-monitoring-tool). | *unset (disabled)* |

**What each costs.** Every API process takes about 0.3 GB of container memory at start and about 0.4 GB under load (measured with 50 active users on 5,000 budget lines). With several, the supervising process adds a few MB. Every API process can open up to `DB_POOL_MAX` connections to PostgreSQL. Count:

- memory: `API_WORKERS` × 0.4 GB for the API, plus what PostgreSQL uses if it runs on the same server. 4 GB is the minimum for any server. If you [build the images yourself](installation.md#build-the-images-yourself), count 6 GB: building both images at once took about 3.2 GB at its peak;
- connections: `API_WORKERS` × `DB_POOL_MAX` must stay under PostgreSQL's `max_connections` (100 by default) minus about 15. The API checks this at start and writes a warning in its log when it does not fit, with a value that would.

**Suggested values.** For about 50 people working at the same time, run two API processes.

| People working at the same time | `API_WORKERS` | Peak memory of the API container | Where the figures come from |
|---|---|---|---|
| Up to 50, short requests only | 1 | 0.6 GB | Measured with 50 simulated users |
| Up to 50, with imports, exports or reports during the day | 2 | 0.9 GB | Measured with 50 simulated users, without long requests |
| More than 50 | 4 | 1.6 GB | Estimate. The memory was measured with 50 simulated users, and no larger number was tried |

The measure ran on 5,000 budget lines, on one machine of 8 cores, with PostgreSQL beside the API. Opening a line took 100 ms (95th percentile) with one process, 83 ms with two and 79 ms with four. The second process is there for long requests (an import, an export, a report): while one runs, the other process keeps answering everyone else. [Size the API](installation-kubernetes.md#size-the-api) gives the full figures and what the measure leaves out.

**Connections.** Keep `DB_POOL_MAX` at its default, 20. The measure ran with this value: at most 22 connections were open at once, and at most 8 queries ran at once. Four processes can open 80 connections, which fits PostgreSQL's default limit. With five processes or more, lower `DB_POOL_MAX` or raise `max_connections`.

**Server memory.** The measure covers the API container only. For the whole server, 8 GB with PostgreSQL on it is an estimate (see [Prerequisites](installation.md#prerequisites)). Long requests add to the memory of the table.

Keep `API_WORKERS` at or below the number of CPU cores the server gives Kadratis. Changes take effect when the API container is created again (`docker compose -f infra/compose.onprem.yml up -d api`).

## Running the images yourself

The installation of this guide runs the images with `infra/compose.onprem.yml`, which needs none of this section. The Kubernetes chart applies it already: see [Installation on Kubernetes](installation-kubernetes.md). Read it when you run the images with an orchestrator of your own.

**Migrations as a step of their own.** By default the API container runs the database migrations before the API starts. To run them apart (a Kubernetes Job before each upgrade), start the API image with the command `node scripts/migrate-and-start.js --migrate-only`, and the API with `SKIP_MIGRATIONS=true`.

- The migration step runs the same checks as a normal start (it waits for the database, checks the role, migrates in one transaction), then exits without starting the API. Exit code `0`: done, including when nothing was pending. `1`: a failure, the log says which. The migrations of a run are committed together or not at all: when one fails, none is applied. The role check before them may already have removed `SUPERUSER` and `BYPASSRLS` from the role, and a failure after them (the document repair with `INTEGRATED_DOCS_AUTO_ROLLOUT_STRICT=true`) leaves them applied. `2`: `SKIP_MIGRATIONS` is on in its environment. `143`: the step was stopped (`SIGTERM`); a migration in progress is rolled back.
- Two runs at once take turns: the one that waits says so in its log (`Another instance holds the migration lock, waiting...`), then finds nothing to do. Each run migrates on the database session that holds its turn: if that session ends, its migrations are rolled back and the next run applies them. A Job retried or started twice applies nothing twice. In `pg_stat_activity`, the sessions of the migration step are named `kadratis-migrate`.
- Connect the migration step to PostgreSQL directly, or through a pool in session mode (PgBouncer `pool_mode = session`). A pool in transaction mode does not keep the turn between two statements.
- Give the migration step and the API the same `DATABASE_URL`. The migration step removes `SUPERUSER` and `BYPASSRLS` from a role that has `SUPERUSER`, as a normal start does; a role with `BYPASSRLS` alone cannot remove it itself. With `SKIP_MIGRATIONS=true` the API only checks the role: it refuses to start with a role that has either attribute.
- The organisation and its administrator (`ADMIN_EMAIL`) are created at the first start of the API, after the migrations. An API started with `SKIP_MIGRATIONS=true` on a database no migration has run on writes `[migrations] SKIP_MIGRATIONS is on and the database has no schema: ...` and exits with code `1`. The orchestrator starts it again after its own restart delay, which can reach 5 minutes on Kubernetes: restart the API instances once the migration step has run (`kubectl rollout restart`, or delete the pod) to skip that wait. On a database some migrations behind, it writes how many are pending and serves: `/health/ready` answers `503` until the migration step has run, then `200`, without a restart.

**Probes.** The API listens on port 8080.

| Probe | Route | Answer |
|-------|-------|--------|
| Liveness and start-up | `GET /health` | `200` as long as the process serves requests. It reads no database. |
| Readiness | `GET /health/ready` | `200` when the database answers within 2 seconds and no migration is pending. `503` when the database does not answer, refuses the connection or the password, or a migration is pending: the instance receives no traffic. An instance that has been ready and has every database connection taken answers `200` with `"database": "busy"`, so a busy instance stays in service. The instance reads the migrations at each check until it finds none pending, then only checks its database connection: an instance that has been ready stays ready if a migration becomes pending later. |

The readiness check takes up to 2 seconds, and a Kubernetes probe gives up after 1 second by default: set `timeoutSeconds: 3` on the readiness probe. The first start of the API on a new database also creates the organisation: give the start-up probe two minutes, as the compose file does. The web image answers `GET /` on its own port.

**User and file system.** Both images run as any user ID, without capabilities, on a read-only root file system (`runAsNonRoot`, `readOnlyRootFilesystem`, `capabilities: drop: [ALL]` and the `restricted` Pod Security level). The API image names its user by number (`1000:1000`); the web image runs as `101`. Each writes only to `/tmp`: mount a writable volume there (an `emptyDir` on disk). For the API, 1 GB is enough without the [vulnerability feed](#optional-vulnerabilities). With the CVE.org source on, count 4 GB: its daily export (about 700 MB in October 2026) is downloaded and unpacked there. For the web image, count 1 GB: nginx keeps uploads (up to 80 MB each) and large answers there while it passes them on.

**The web image.**

| Variable | Description | Default |
|----------|-------------|---------|
| `KANAP_WEB_PORT` | Port the web server listens on inside its container, 1 to 65535. A user other than root cannot always listen below 1024: set `8080` for a container without capabilities. | `80` |
| `KANAP_API_UPSTREAM` | Host and port where the web container reaches the API: on Kubernetes, the name of the API's Service and its port, for example `kadratis-api:8080`. The name is resolved once, when the web container starts: the Service must exist by then, and the web container must be restarted if its address changes. | `api:8080` |

An invalid value stops the web container at once, with a line that names the variable. These two variables belong to the web container's environment: the `.env` file of the API does not reach it.

## Full example (.env)

<!-- env-example:start. Generated by "npm run env:generate" in backend/ from backend/src/config/env-registry.ts: change the registry, not this block. -->
```bash
# =============================================================================
# Kadratis On-Premise Configuration
# =============================================================================

# DEPLOYMENT MODE (required)
DEPLOYMENT_MODE=single-tenant

# TENANT CONFIGURATION (optional, defaults shown)
# Set them before the first start.
DEFAULT_TENANT_SLUG=default
DEFAULT_TENANT_NAME=My Organization
DEFAULT_TENANT_LANGUAGE=en

# ADMIN CREDENTIALS (required)
# They change nothing while an active administrator exists. Replace the example password with a
# value of your own, 12 characters or more.
ADMIN_EMAIL=admin@company.com
ADMIN_PASSWORD=ChangeThisPassword123!

# SECURITY (required)
# Generate JWT_SECRET with: openssl rand -hex 32
JWT_SECRET=
# PASSWORD_RESET_SECRET=
# ENTRA_STATE_SECRET=
# MCP_OAUTH_CODE_SECRET=
# MCP_ACCESS_TOKEN_SECRET=
# CREATION_TOKEN_SECRET=
# PROVISIONING_TOKEN_SECRET=

# RUN MODE (recommended)
# Set APP_ENV=production as soon as users reach Kadratis over HTTPS.
# APP_ENV=production

# APPLICATION URL (required: the address users open)
APP_BASE_URL=https://kadratis.your-domain.com

# CORS (required: the exact address users open Kadratis at, comma-separated if several)
CORS_ORIGINS=https://kadratis.your-domain.com

# CLIENT ADDRESS BEHIND THE PROXY (recommended)
# true: one reverse proxy in front of the API. false: nothing in front of it.
RATE_LIMIT_TRUST_PROXY=true

# DATABASE (required)
# A dedicated application role, not postgres. sslmode: disable (same server), require (public
# certificate), no-verify (private certificate).
DATABASE_URL=postgres://kanap:password@your-postgres:5432/kanap?sslmode=require

# INTERNAL CERTIFICATE AUTHORITY (optional)
# NODE_EXTRA_CA_CERTS=/etc/kanap/certs/company-ca.pem

# STORAGE (required: S3-compatible object storage, the bucket must exist)
# S3_FORCE_PATH_STYLE: true for RustFS, MinIO, Garage; false for AWS S3 and R2. S3_REGION: nbg1 when
# unset.
S3_ENDPOINT=https://s3.amazonaws.com
S3_BUCKET=kanap-files
S3_REGION=us-east-1
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
S3_FORCE_PATH_STYLE=false
# FILES_STORAGE=s3

# EMAIL (optional: choose one transport)
# SMTP works on single-tenant only and wins over Resend when both are set.
# RESEND_API_KEY=re_xxxxx
# RESEND_FROM_EMAIL=Kadratis <noreply@your-domain.com>
# SMTP_HOST=smtp.your-domain.com
# SMTP_PORT=587
# SMTP_SECURE=false
# SMTP_USER=
# SMTP_PASSWORD=
# SMTP_FROM=Kadratis <noreply@your-domain.com>

# SSO (optional: Microsoft Entra ID, all four together; on site also set on Administration > Authentication)
# ENTRA_CLIENT_ID=
# ENTRA_CLIENT_SECRET=
# ENTRA_AUTHORITY=https://login.microsoftonline.com/<tenant-id>
# ENTRA_REDIRECT_URI=https://kadratis.your-domain.com/api/auth/entra/callback
# ENTRA_ENRICH_PROFILE=true

# TECHNOLOGY CATALOG (optional, off by default on-premise)
# TECHNOLOGY_CATALOG_SYNC_ENABLED=false
# ENDOFLIFE_API_BASE_URL=

# VULNERABILITIES (optional, off by default on-premise)
# VULNERABILITY_FEED_ENABLED=false
# NVD_API_KEY=
# NVD_API_BASE_URL=
# KEV_FEED_URL=
# EPSS_FEED_URL=
# EUVD_BASE_URL=
# KADRATIS_FEED_ENABLED=
# KADRATIS_FEED_URL=
# LINUX_PACKAGES_FEED_ENABLED=
# LINUX_PACKAGES_FEED_URL=
# CVE_LIST_FEED_ENABLED=
# CVE_LIST_EXPORT_URL=
# CVE_LIST_RELEASES_URL=
# CVE_LIST_DOWNLOAD_URL=

# EXCEL IMPORTS (optional, on by default)
# IMPORT_XLSX=true

# EXCHANGE RATES (optional, defaults are fine)
# FX_SPOT_API_KEY=
# FX_SPOT_BASE_URL=
# FX_SPOT_CACHE_TTL_MS=
# FX_LOGIN_REFRESH_INTERVAL_MS=
# FX_LOGIN_REFRESH_INTERVAL_DAYS=
# WB_BASE_URL=
# WB_CSV_URL=
# WB_CACHE_DIR=
# WB_CACHE_TTL_MS=
# WB_CSV_CACHE_TTL_MS=
# WB_RETRY_DELAY_MS=

# AI FEATURES (optional, all off by default)
# With BRAVE_SEARCH_API_KEY, each web search sends its words to Brave Search.
# AI_CHAT_ENABLED=false
# AI_MCP_ENABLED=false
# AI_SETTINGS_ENABLED=false
# SETTINGS_ENCRYPTION_SECRET=
# BRAVE_SEARCH_API_KEY=

# AI LIMITS (optional, defaults are fine)
# AI_CHAT_MAX_TOKENS=16384
# AI_CHAT_REASONING_MAX_TOKENS=16384
# AI_CHAT_PROVIDER_TIMEOUT_MS=300000
# AI_CHAT_MAX_TOOL_ITERATIONS=40
# AI_CHAT_SEARCH_ALL_NO_PROGRESS_CALL_THRESHOLD=4
# AI_RETENTION_PURGE_GRACE_DAYS=30
# AI_AGENT_NEED_BUILDER_MAX_TOKENS=5000
# AI_AGENT_KNOWLEDGE_PLANNER_MAX_TOKENS=4000
# AI_AGENT_KNOWLEDGE_INTERPRETER_MAX_TOKENS=4000
# AI_AGENT_ACTION_PLANNER_MAX_TOKENS=6000
# AI_AGENT_ADMINISTRATIVE_REPLY_MAX_TOKENS=3000
# AI_AGENT_SYNTHESIS_MAX_TOKENS=8000
# AI_AGENT_TECHNICIAN_BRIEF_MAX_TOKENS=3000
# AI_AGENT_DIAGNOSTIC_BRIEF_MAX_TOKENS=6000
# AI_AGENT_VISION_EXTRACTION_MAX_TOKENS=12000
# AI_AGENT_ACTION_PLANNER_TIMEOUT_MS=120000
# AI_AGENT_DIAGNOSTIC_BRIEF_TIMEOUT_MS=120000
# AI_AGENT_KNOWLEDGE_LLM_TIMEOUT_MS=120000
# AI_AGENT_REPLY_SYNTHESIS_TIMEOUT_MS=120000
# AI_AGENT_VISION_EXTRACTION_TIMEOUT_MS=120000
# AI_AGENT_VISION_MAX_IMAGES=5
# AI_AGENT_VISION_MAX_IMAGE_BYTES=20971520
# AI_AGENT_INGESTION_PROCESS_BUDGET_MS=210000
# AI_AGENT_MONITORING_PROCESS_BUDGET_MS=210000
# AI_AGENT_ACTION_PLANNER=
# AI_AGENT_DIAGNOSTIC_BRIEF=
# AI_AGENT_KNOWLEDGE_LLM_PLANNER=
# AI_AGENT_NEED_BUILDER_LLM=
# AI_AGENT_REPLY_SYNTHESIS=

# OUTBOUND ADDRESSES AND EXPORTS (optional, empty by default)
# SSRF_ALLOWED_HOSTS=
# EXPORT_ALLOWED_IMAGE_HOSTS=
# EXPORT_ALLOW_LOOPBACK_IMAGE_HOSTS=false
# EXPORT_MEDIA_BASE_URL=

# ADVANCED (optional, defaults are fine for most deployments)
# JWT_ACCESS_TOKEN_TTL=15m
# JWT_REFRESH_TOKEN_TTL=4h
# PASSWORD_RESET_TTL=1h
# INVITE_LINK_TTL=7d
# JWT_LEGACY_ACCESS_TOKEN_DEADLINE=<YYYY-MM-DDTHH:MM:SSZ>
# RATE_LIMIT_ENABLED=true
# LOG_LEVEL=
# NO_COLOR=
# ATTACHMENT_CLEANUP_DRY_RUN=false

# START-UP AND MIGRATIONS (optional, defaults are fine)
# SKIP_MIGRATIONS=false
# MIGRATION_MAX_ATTEMPTS=30
# MIGRATION_RETRY_DELAY_MS=2000
# DEBUG_MIGRATIONS=
# INTEGRATED_DOCS_AUTO_ROLLOUT=off
# INTEGRATED_DOCS_AUTO_ROLLOUT_STRICT=false
# INTEGRATED_DOCS_BATCH_SIZE=100
# INTEGRATED_DOCS_BATCH_PAUSE_MS=0
# INTEGRATED_DOCS_VERIFY_BATCH_SIZE=200

# EMAIL QUEUE (optional, defaults are fine)
# EMAIL_QUEUE_MIN_INTERVAL_MS=
# EMAIL_RATE_LIMIT_MAX_RETRIES=5
# EMAIL_RATE_LIMIT_RETRY_BASE_MS=1500
# EMAIL_RATE_LIMIT_RETRY_MAX_MS=30000
# EMAIL_RATE_LIMIT_RETRY_JITTER_MS=250

# CAPACITY (optional)
# API_WORKERS=1
# DB_POOL_MAX=20
# SHUTDOWN_DRAIN_TIMEOUT_MS=20000
# OPS_METRICS_TOKEN=

# DATABASE CONNECTIONS (optional, defaults are fine)
# DB_POOL_MIN=2
# DB_POOL_IDLE_TIMEOUT=30000
# DB_POOL_CONNECTION_TIMEOUT=10000
# DB_APP_NAME=cio-api
# DB_LOCK_TIMEOUT_MS=5000
# DB_STATEMENT_TIMEOUT_MS=30000
# DB_IDLE_IN_TRANSACTION_TIMEOUT_MS=60000
```
<!-- env-example:end -->

## Firewall rules

After installation, Kadratis can run fully air-gapped if email, SSO, AI, FX rate, vulnerability and technology catalog features are all disabled.

### Inbound

| Port | Protocol | Purpose |
|------|----------|---------|
| 443 | TCP | HTTPS: nginx reverse proxy serving the application |
| 80 | TCP | HTTP: redirects to HTTPS (and answers certificate renewals when you use Let's Encrypt) |
| 22 | TCP | SSH, for administration. Allow it before you enable a firewall |
| 443 | TCP | From `160.79.104.0/21`, only to connect Claude and Claude Desktop over MCP without a key (see [Connecting AI assistants over MCP](#connecting-ai-assistants-over-mcp)) |
| 443 | TCP | From the servers of OpenAI or xAI, only to connect ChatGPT or Grok over MCP without a key (same section) |

Nothing else needs to be reachable from the network. In particular, PostgreSQL (5432) and the object storage (9000) are for the Docker networks of the server only.

### Outbound: installation and upgrades { #outbound-installation-and-upgrades }

These destinations are needed at installation, at each upgrade and at each rollback, and the first time the smoke test runs. They can be closed between these operations.

| Destination | Port | Purpose |
|-------------|------|---------|
| `github.com`, `*.githubusercontent.com` | 443 | Clone Kadratis source code; download the RustFS release files (the installation example) |
| `ghcr.io`, `pkg-containers.githubusercontent.com` | 443 | Download the Kadratis images (`docker compose pull`) |
| `download.docker.com` | 443 | Docker APT repository |
| `registry-1.docker.io`, `auth.docker.io` | 443 | Pull the smoke test image (`node:24-alpine`) the first time the test runs, and the base images when you build the images yourself. Each pull first gets a token from `auth.docker.io` |
| `production.cloudflare.docker.com`, `production.cloudfront.docker.com` | 443 | Download the image layers: Docker Hub redirects each pull to these hosts |
| `registry.npmjs.org` | 443 | npm dependencies, only when you build the images yourself |
| `dl-cdn.alpinelinux.org` | 80/443 | Alpine packages, only when you build the images yourself |
| Ubuntu APT mirrors | 80/443 | System packages (PostgreSQL, nginx, etc.) |
| `acme-v02.api.letsencrypt.org` | 443 | Certificates, only with Let's Encrypt (also at each renewal) |

Docker can change the download hosts of Docker Hub. Docker keeps the current list in its [allowlist](https://docs.docker.com/desktop/enterprise/allow-list/). A pull uses two rows of that page: "Docker Pull/Push" (`registry-1.docker.io`, `production.cloudfront.docker.com`) and "Authentication" (`auth.docker.io`). These rows also apply to a server with Docker Engine.

### Outbound: runtime (conditional)

Only required if the corresponding feature is enabled.

| Destination | Port | Purpose | When |
|-------------|------|---------|------|
| `api.resend.com` | 443 | Transactional email | If `RESEND_API_KEY` is set |
| Your SMTP relay or provider | 25 / 465 / 587 | Transactional email via SMTP | If `SMTP_HOST` is set |
| `login.microsoftonline.com` | 443 | Entra ID SSO metadata & tokens | If Entra SSO is configured |
| `graph.microsoft.com` | 443 | Profile enrichment at sign-in and the daily directory sync | If Entra SSO is configured |
| Your OpenID Connect server | 443 or your server's port | Its configuration, its keys and the sign-in exchange | If OpenID Connect SSO is configured |
| The AI provider you configure (or your own model server) | 443 or your server's port | Chat, agents | If AI features are enabled and a model is set up |
| `claude.ai` | 443 | Reads the description of Claude, Claude Desktop or Claude Code when a user connects it over MCP without a key | If `AI_MCP_ENABLED=true` and users connect over OAuth (not needed for API keys) |
| `chatgpt.com`, `grok.com` | 443 | Reads the description of ChatGPT or Grok when a user connects it over MCP without a key | Same as `claude.ai` |
| `services.nvd.nist.gov`, or your mirror | 443 | Published vulnerabilities (NVD) | If `VULNERABILITY_FEED_ENABLED=true` |
| `raw.githubusercontent.com`, or your mirror | 443 | CISA catalog of known exploited vulnerabilities (CISA GitHub mirror) and the Kadratis advisories | If `VULNERABILITY_FEED_ENABLED=true` |
| `epss.empiricalsecurity.com`, or your mirror | 443 | Daily EPSS scores | If `VULNERABILITY_FEED_ENABLED=true` |
| `euvdservices.enisa.europa.eu`, or your mirror | 443 | European vulnerability database (ENISA): European catalog and EUVD identifiers | If `VULNERABILITY_FEED_ENABLED=true` |
| `security-metadata.canonical.com`, `archive.ubuntu.com`, `osv-vulnerabilities.storage.googleapis.com`, `deb.debian.org`, `dl-cdn.alpinelinux.org` | 443 | Security advisories of Ubuntu, Debian, Red Hat, AlmaLinux, SUSE and Alpine, and the package lists of Ubuntu, Debian and Alpine | If `VULNERABILITY_FEED_ENABLED=true` and an inventory lists the packages of Linux servers, or an application has containers, unless `LINUX_PACKAGES_FEED_ENABLED=false` or `LINUX_PACKAGES_FEED_URL` names a mirror |
| `api.github.com`, `github.com`, `release-assets.githubusercontent.com` | 443 | The CVE.org list (records written by the publishers) | If `VULNERABILITY_FEED_ENABLED=true`, unless `CVE_LIST_FEED_ENABLED=false` or `CVE_LIST_EXPORT_URL` names a mirror |
| `endoflife.date`, or your mirror | 443 | Versions and end of support dates of the technology catalog | If `TECHNOLOGY_CATALOG_SYNC_ENABLED=true` |
| `api.worldbank.org` | 443 | Annual FX rates | Optional |
| `open.er-api.com` | 443 | Spot FX rates | Optional |

### Internal (no firewall rule needed from outside)

These connections stay on the server: loopback or the Docker networks.

| Connection | Port | Notes |
|------------|------|-------|
| nginx → API container | 8080 | Bound to `127.0.0.1` |
| nginx → web container | 8081 | Bound to `127.0.0.1` |
| API container → PostgreSQL | 5432 | Via `host.docker.internal`, which is the Docker bridge address of the server (`172.17.0.1` by default). Allow it from the Docker networks only (`172.16.0.0/12`). |
| API container → object storage | 9000 | Same path. In the installation example the storage listens on `172.17.0.1` only. |
| API container → mail relay on the server | Its `SMTP_PORT` | Only when the relay runs on the Kadratis server. Same path: the relay listens on `172.17.0.1`, and the rule allows its port from `172.16.0.0/12`. |

By default, Docker gives its first 15 networks ranges inside `172.16.0.0/12` (`172.17.0.0/16` to `172.31.0.0/16`), then `/20` blocks of `192.168.0.0/16`. On a fresh server the Kadratis containers use `172.18.0.0/16`. A server that already has many Docker networks can place them in `192.168.x.x`, outside these rules. After the first start, `docker network inspect infra_default` shows their subnet. If it is outside `172.16.0.0/12`, add it to the firewall rules and to the PostgreSQL `pg_hba.conf` line. The same subnet also gives a narrower rule.

## Background jobs

The API runs the scheduled jobs below. The times below are the defaults, in UTC (the clock of the API container). Administrators see the jobs under **Administration → Installation → Scheduled tasks** (see [Scheduled Tasks](../scheduled-tasks.md)), where each one can be switched off, rescheduled or run on demand.

| Job | When | What it does |
|-----|------|--------------|
| `check-expirations` | Daily 08:00 | Emails the owners of contracts and budget lines 30, 14, 7 and 1 day(s) before a contract's next cancellation deadline, the end of a contract that will not renew, or a line's end of validity. Only users who switched these notifications on receive them, once per day. |
| `contract-renewal-tasks` | Daily 07:30 | Creates a renewal decision task for the owner of each contract whose cancellation deadline, or end for a contract without renewal, enters the decision window. One task per contract and term. See [Contracts](../contracts.md#renewal-decisions). |
| `send-weekly-reviews` | Hourly | Sends the weekly review digest to users who opted in, at their own day and time zone. |
| `lifecycle-status-sync` | Hourly, and once at start | Switches master data, contracts, OPEX and CAPEX lines to disabled once their end of validity has passed. |
| `entra-directory-sync` | Daily 03:00 | Refreshes user attributes and disables accounts removed or deactivated in the directory. Works only when Entra SSO is connected and approved. See [Microsoft Entra SSO](sso-entra.md). |
| `attachment-orphan-cleanup` | Daily 03:00 | Removes the attachment records of inline images that no text uses any more. Moves the documents of a deleted record (an application overview, for example) to the unfiled documents of the Managed Docs library, with an entry in the audit log, so an administrator can review them. |
| `storage-ghost-cleanup` | Sunday 04:00 | Removes stored files that have no attachment record and are older than 7 days. |
| `list-context-purge` | Daily 03:30 | Deletes saved list filters nobody used for 90 days. |
| `auth-event-retention` | Daily 03:40 | Deletes sign-in events older than the retention set on the [Security](../security.md) page (365 days by default) from the audit log. |
| `ai-conversation-retention` | Daily 02:00 | Archives and purges AI conversations according to the retention settings. |
| `ai-search-index-reindex` | Daily 03:00 | Rebuilds the search index used by the AI features. |
| `ai-agent-activity-retention-purge` | Daily 03:25 | Deletes agent activity older than each agent's retention. |
| `ai-mutation-preview-expiration` | Every 5 minutes | Expires AI change previews that nobody approved in time. |
| `ai-helpdesk-glpi-new-ticket-ingestion` | Every 5 minutes | Reads new GLPI tickets for the helpdesk agent. |
| `ai-sre-monitoring-alert-ingestion` | Every 5 minutes | Reads new alerts of the connected monitoring tool for the SRE agent. |
| `glpi-inventory-read` | Every 6 hours | Reads the software inventory of the connected GLPI and updates the servers already decided. |
| `kad-inventory-review` | Every 5 minutes, and at start | Goes on with the inventory checks of Kad that a stop or a limit interrupted. |
| `netbox-inventory-sync` | Hourly | Keeps assets in step with the connected Netbox inventory. |

The jobs of the Entra, Netbox, GLPI, monitoring and AI features find nothing to do until that feature is set up.

With several API processes (`API_WORKERS`), each job still runs once per scheduled time: the processes agree through the database on which one runs it. When the API stops (an upgrade), a job in progress gets the drain time to finish; one still running then is shown as failed ("interrupted") in the scheduled tasks list and runs again at its next time.

The jobs need the API to run as a long-running process, which the containers do. `check-expirations` and `send-weekly-reviews` build their email links from `APP_BASE_URL`. If it is not set, they skip their work and the API writes one log line ("application URL is not configured"). If no outbound email transport is configured, they skip sending.
