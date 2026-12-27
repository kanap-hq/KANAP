# Security

The Security page sets how long a session lasts without activity, how long the links Kadratis sends by email stay valid, and how long sign-in events are kept in the audit log.

## Where to find it

- Module: **Administration**
- Path: **Administration → Installation → Security**
- Route: `/admin/installation/security`
- Access: on an on-premise installation, the **Administrator** role with access to all data; on the hosted service, the platform administrator, on the platform host. Anyone else sees the access denied page.

On the hosted service, the durations apply to every workspace of the platform.

## Sessions and links

Each duration is a whole number and a unit: minutes, hours or days. An empty field uses the default, shown in grey. A duration is saved when you leave the field (the number and its unit together) or press **Enter**, with no restart. **Escape** drops a change not saved yet.

| Setting | What it sets | Default | Allowed |
|---------|--------------|---------|---------|
| **Inactivity before sign-out** | How long a session stays open without activity. Past it, the person signs in again. | 4 hours | 15 minutes to 30 days |
| **Password reset link** | How long a link to choose a new password stays valid. The same duration applies to the link that confirms the link of a single sign-on account to an existing account. | 1 hour | 5 minutes to 7 days |
| **Invitation link** | How long the link to set a password in an invitation stays valid. | 7 days | 1 hour to 30 days |

A value outside these bounds is refused under the field and not saved.

Set the inactivity longer than the access token lifetime (`JWT_ACCESS_TOKEN_TTL`, 15 minutes by default). With a shorter inactivity, a session can end before the browser renews it, even while the person is working.

### What a change does

A new duration applies to the links sent afterwards and to each session at its next renewal. Nothing already open or sent changes:

- A link already sent keeps the duration it was sent with. The email that carries it states that duration.
- A session in use takes the new inactivity at its next renewal, within the access token lifetime. A session already idle keeps its deadline.
- No session is closed by the change.

## Retention

**Sign-in events** sets how long sign-in and session events (sign-in, failed sign-in, sign-out, password reset) stay in the [audit log](audit-log.md). The default is 365 days; the allowed range is 30 to 3,650 days. Other entries of the audit log, including the change of this setting, are not affected.

The field is saved when you leave it. A shorter retention than the one that applies asks for a confirmation first: the events older than the new retention are deleted the next night, by the `auth-event-retention` task (see [Scheduled tasks](scheduled-tasks.md)), and cannot be recovered. **Cancel** or **Escape** keeps the saved value. A longer retention is saved without a confirmation and brings back nothing already deleted.

## Settings from the configuration file

The configuration file wins. When it sets `JWT_REFRESH_TOKEN_TTL`, `PASSWORD_RESET_TTL` or `INVITE_LINK_TTL`, the matching field shows the file's value, locked, with **Set in the configuration file**. A value that no unit holds whole shows in seconds. To set it on this page, remove the line from the file and restart Kadratis. A value the file sets but Kadratis cannot read (`0`, a negative duration, an unknown format) is ignored: the field says so, the value set on this page or the default applies, and the API logs a `[CONFIG]` warning at start. The variables are described in [On-premise configuration](on-premise/configuration.md#optional-advanced).

The retention of sign-in events has no variable in the file.

## What stays in the configuration file

- The access token lifetime (`JWT_ACCESS_TOKEN_TTL`).
- On the hosted service, the CAPTCHA of the public forms (`CAPTCHA_MODE` and the Turnstile keys).
- The days a Kad conversation past its retention is kept before it is deleted (`AI_RETENTION_PURGE_GRACE_DAYS`).

## Audit

Every change is recorded in the audit log, with the settings changed: the durations in seconds, the retention in days. A confirmation cancelled records nothing.
