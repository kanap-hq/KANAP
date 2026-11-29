# Branding

Use the Branding page to apply your company identity across Kadratis. You set the workspace name, the logo and the primary colors here, and the change is visible to every user on your tenant the next time they reload the page.

## Where to find it

- Module: **Administration** menu → **Branding**
- Route: `/admin/branding`
- Permission: `organization:reader` to view, `organization:admin` to change. A reader sees the same fields, greyed out, with no button
- Available only on tenant hosts (not on the platform-admin host)

Changes apply to your current tenant only.

## What you can customize

The page has the **Workspace name** field and two sections, **Logo** and **Primary colors**. The logo and the colors are optional. Without a logo of your own, the header shows the Kadratis logo. Without custom colors, Kadratis uses its default theme colors.

- **Workspace name**
  - Identifies your workspace in the header, the browser tab, e-mails and AI tools (see [Where the workspace name appears](#where-the-workspace-name-appears))
  - From 1 to 120 characters
  - The workspace address stays as it is
- **Logo**
  - Appears in the top app bar (when logged in)
  - Appears on the login page header
  - An optional second logo for dark mode
  - Without a logo of your own, the Kadratis logo, in its light or dark version
  - **Use the workspace name** shows the name in place of any logo
- **Primary colors**
  - One primary color for **light mode**
  - One primary color for **dark mode**
  - Used by the app bar, primary buttons, and links

## Workspace name

Type the name. It is saved after a short pause in typing, or when you leave the field. An empty name or one longer than 120 characters is not saved: the error stays under the field until you correct it.

**Restore the default visual identity** leaves the name as it is. It removes the logos and the custom colors, and unticks **Use the workspace name**.

## Where the workspace name appears

- **App header and sign-in page**: when **Use the workspace name** is ticked, the header shows the name in place of the logo, and the sign-in page shows the Kadratis symbol and the name.
- **Browser tab**: the tab title is the name. A project, request, task or budget line page shows the record first, for example `PRJ-3 New ERP | Acme`.
- **Installed app**: when someone installs Kadratis on a phone or a desktop, the app takes the name.
- **E-mails**: the header shows the name when **Use the workspace name** is ticked, else your logo or the Kadratis logo. The subjects of the password reset, invitation, weekly review and workspace reset e-mails carry the name, for example "Reset your password on Acme". The weekly review button reads "Open Acme". In the cloud, the sender name reads "Acme via Kadratis". On-premise, the sender is the one set in the installation (`SMTP_FROM`).
- **AI tools**: when an AI tool (Claude, ChatGPT and others) connects through the MCP server, the authorization page shows the name, and the tool shows it as the server name.

With no name set, or with the on-premise default name "My Organization", these places show "Kadratis".

## Logo setup

### Supported files

- Formats: `PNG`, `JPG/JPEG`, `GIF`, `WEBP`
- Max size: `20 MB`
- A file whose content is not an image in one of these formats is refused, whatever its name.

### Recommended logo format

- Use a wide, horizontal logo (transparent background preferred).
- Keep important content centered: the header area is compact.
- For sharp rendering, use at least about 2× the displayed size (for example `280x72` or higher).

### How to set it

The section shows a light header preview and a dark header preview, each with its own **Upload logo** and **Remove logo** buttons. Without a logo of your own, the previews show the Kadratis logo.

1. Under the light preview, click **Upload logo** and choose your file. The logo is published as soon as you choose it.
2. If your logo does not read well on a dark background (dark text, for example), upload a second version under the dark preview.
3. With a light mode logo and no dark mode logo, **Use the light mode logo** decides what dark mode shows: the light mode logo when it is on, the dark Kadratis logo when it is off. The switch shows only in that case.
4. Check both previews.

To show the workspace name in place of any logo, tick **Use the workspace name**. It applies at once to the header and the e-mails; the sign-in page shows the Kadratis symbol and the name. While it is ticked, the logo fields and the dark mode switch are greyed, the hint beside the box says why, and your logos stay saved for when you untick it.

A file larger than 20 MB is refused before it is sent. A file that is refused leaves the current logo in place, with the reason under its preview.

To remove a logo, click **Remove logo** under its preview. It is removed at once, and the other logo stays.

Dark mode shows the dark mode logo when there is one. Light mode shows the light mode logo. Each mode without a logo of its own shows the Kadratis logo of that mode: with a dark mode logo only, light mode shows the Kadratis logo. E-mails always use the light mode logo, or the Kadratis logo, since their background is light.

## Primary color setup

You can set colors for **Light mode primary** and **Dark mode primary** independently. Each color offers four ways to enter a value:

- Hex input (`#RRGGBB`), saved when you leave the field. A value in another format is not saved, and the error stays under the field.
- A color picker dialog (palette icon), saved when the picker closes
- Preset palette chips (one curated row per mode), saved at the click
- A **Clear** action to remove the custom value, saved at the click

### Light/dark behavior

- **Light mode primary** is used in light mode.
- **Dark mode primary** is used in dark mode.
- If only one mode has a color, Kadratis reuses that color in the other mode as a fallback.
- If both fields are empty, Kadratis uses its default theme colors.

### Contrast warning

After you pick colors, the page evaluates how readable text is against the chosen background. If contrast falls below the readable threshold for either mode, an advisory warning appears with the contrast ratio.

The warning blocks nothing: the colors are saved. Low contrast usually means white text on a pale color or dark text on a saturated color, both of which become tiring to read in real interfaces.

## Saving and restoring

Each field saves itself, with no Save button: the name after a pause in typing or when you leave the field, a typed color when you leave the field, a logo as soon as you choose it, and a preset, **Clear**, the color picker, the dark mode switch and **Use the workspace name** at once. Next to the page title, the page says **Saving…**, then **Saved**. A value that is refused goes back to the saved one, with the reason under its field.

**Restore the default visual identity**, at the top of the page, removes both logos and clears the custom colors, dark mode uses the light mode logo again, and **Use the workspace name** is unticked: the header shows the Kadratis logo. The workspace name stays. It asks for confirmation first, and shows only when something differs from the default.

Every change is recorded in the **Audit log**, on the workspace: who changed what, with the value before and after. A logo replaced by another file is recorded as replaced. File names and storage locations are not recorded.

## Tips

- **Test in both themes**: switch between light and dark theme after a change. The same brand color rarely works in both modes.
- **Prefer a transparent background**: simple logos with transparent backgrounds give the cleanest header rendering, especially in dark mode.
- **Use Restore deliberately**: it removes both logos and all custom colors in one step. To take back a single change, set the previous value again.
- **Brand colors are for accents**: Kadratis uses the primary color on app bars, primary buttons, and links. Pick something that reads cleanly at button size, not just on a marketing site.
