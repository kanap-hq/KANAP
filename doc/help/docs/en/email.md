# Email

The Email page sets how Kadratis sends its messages: invitations, password resets, notifications and summaries. On an on-premise installation you choose between your own SMTP server and Resend. On the hosted service the page holds the Resend account of the platform.

## Where to find it

- Module: **Administration**
- Path: **Administration → Installation → Email**
- Route: `/admin/installation/email`
- Access: on an on-premise installation, the **Administrator** role with access to all data; on the hosted service, the platform administrator, on the platform host. Anyone else sees the access denied page.

## Choosing how mail is sent

On an on-premise installation, **Send through** offers **SMTP server** and **Resend**. The card of the provider you pick appears below it. Nothing changes until you save that card: saving it also makes it the provider that sends.

When nothing is chosen and the configuration file sets neither provider, Kadratis sends no email. Invitations and password resets then send nothing: see [Password reset](on-premise/operations.md#password-reset) for the fallback.

The choice is hidden when the configuration file sets the email variables: the file then chooses (see [Settings from the configuration file](#settings-from-the-configuration-file)).

## The SMTP server card

On-premise only. The fields:

- **Server address**: the host name of your mail server or relay.
- **Port**: usually `587`, or `465` with implicit TLS. Empty means `587`.
- **Implicit TLS**: on for port `465`. Off for `587` and `25`: the connection then switches to TLS when the server offers it. It follows the port; only a mode contrary to the port is kept.
- **User name** and **Password**: the account the server accepts for sending. Leave both empty for a relay that trusts the Kadratis server without a sign-in. A password needs a user name; emptying the user name removes the saved password.
- **Sender**: the address the messages come from, as `Name <address>`. Your mail server must allow it.

Each field has a tooltip that says where to find its value.

The saved password is never shown. **Replace** opens the field for a new one; **Escape** or **Cancel** keeps the saved password. A saved password only goes to the server it was entered for: when you change the server address, the port or the TLS mode, the page empties the password field and asks you to enter the password again before you save.

To remove the SMTP server, empty **Server address** and choose **Save**, then **Remove** in the confirmation. The address, the user name, the password and the sender are deleted, the card starts again as never tested, and no email is sent until another way of sending is set.

## The Resend card

- **API key**: in your Resend account, on the API Keys page. A key with sending access is enough.
- **Sender**: an address on a domain verified in your Resend account (Domains page). Without it, mail is sent from a Kadratis address.

The saved key is never shown. **Replace** opens the field for a new one, and **Escape** or **Cancel** keeps the saved key. To remove the key, choose **Replace**, leave the field empty, choose **Save**, then **Remove** in the confirmation: no email is sent through Resend until a key is set. The sender stays.

## Testing

**Test** sends one message to your own sign-in address, with the values on the card, typed or saved. Nothing is saved by a test, so you can test a new password before saving it. A test is limited to five per person in ten minutes.

A green line says the message left: check your mailbox. When the configuration file sets `EMAIL_OVERRIDE`, the message goes to that address instead, and the green line says so. When the test fails, the card says why, for example:

- The server address cannot be found.
- The server refused the connection or cannot be reached on this port.
- The server's certificate is not trusted (see [Certificates from an internal authority](on-premise/configuration.md#optional-certificates-from-an-internal-authority)).
- The server refused the user name or the password.
- The server refused the sender address.
- Resend refused the API key, or the sender's domain is not verified in Resend.

When your sign-in address is on an example domain (one that ends with `.example`), the test sends nothing and says so.

## Saving

**Save** writes the card and applies it at once: the next message goes through the new settings, with no restart. Every save is recorded in the audit log, without the password or the key.

## Settings from the configuration file

The configuration file wins. As soon as it sets one of the SMTP variables (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`), the whole SMTP card is read from the file and shown locked. The same goes for the Resend card with `RESEND_API_KEY` and `RESEND_FROM_EMAIL`. A locked card shows what the file lacks, for example a sender, and **Test** still works on it. To set the values on this page, remove those lines from the file and restart Kadratis. The variables are described in [On-premise configuration](on-premise/configuration.md#optional-email-via-smtp-single-tenant-on-premise-only).

## The encryption key

Kadratis stores the SMTP password and the Resend key encrypted with `SETTINGS_ENCRYPTION_SECRET`. Without that variable in the configuration file, the page cannot save a password or a key, and says so under the field; the other fields still save and **Test** still works. A saved password or key becomes unreadable if the encryption key changes: the card then asks you to enter it again. An unreadable Resend key can also be removed: leave its field empty, choose **Save**, then **Remove**. See [Optional: AI features](on-premise/configuration.md#optional-ai-features) for the variable.
