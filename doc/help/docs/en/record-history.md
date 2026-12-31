# Record history

The history of a record lists the changes made to it: who changed what, and when. It answers everyday questions such as "who raised this amount?" or "when was this contract unlinked?" without a visit to the audit log.

## Where to find it

- **History tab**, the last tab of the record: budget lines (see [Budget lines](budget-lines.md#history)), contracts, companies, departments, suppliers, locations, connections, interfaces, applications, assets, technologies, incidents, projects, requests, tasks and contributors.
- **History button** in the header, which opens the history in a side panel: [utilities](utilities.md), accounts, cost centers, working-day calendars, business processes, analytics dimensions and values, and contacts.
- **History tab** of a knowledge document, below the list of its versions.
- **History tab** in the window of a person, after **Identity** and **Data access** (**Administration > Users**), and **History button** in the card of a role (**Administration > Roles**).

An incident also keeps its **Journal** tab. The journal tells what happened during the incident. The history lists the changes made to the record.

The activity feed of a project, a request or a task shows comments and decisions only. The changes made to the record are in its history. On a task, a comment written with a status change shows that change.

## Who can see it

- Anyone who can open the record can read its history. No extra permission is needed.
- With data access limited to some companies or cost centers, a person sees the history of the records within their access only. See [Data access](data-access.md).
- A restricted incident stays hidden from people who cannot see it, and so does the history of its tasks.
- The history of a person and of a role is the exception: only a person who administers users and has access to all data can read it. It shows for every person you open, your own account and a person with more rights than you included.
- Once a person or a role is deleted, its history no longer opens from these screens. The deletion entry stays in the [Audit log](audit-log.md).

## What an entry shows

The history lists one entry per change, the most recent at the top. Each entry shows:

- the date and time of the change;
- its author: a person, **System** for changes Kadratis makes by itself, **Import** for changes loaded from a file, or **Kad for** a person when the assistant made the change on their behalf;
- for the record itself, the event: **Created**, **Updated** or **Deleted**; for its parts, the title or the event of the part;
- each changed field, with its value before and after (`before → after`).

A change of amount names the year, the column, the total of the year before and after, and the months that changed. The fields of an entry follow the alphabetical order of their names, as in the [Audit log](audit-log.md).

A change made by Kad leaves the same entries as the same change made on the screen, marked **Kad for** the person who approved it. When you ask Kad to undo a change, the undo leaves its entries in the same way.

Long histories load in pages: click **Load more** at the bottom of the list to see older changes.

## Changes to the parts of a record

The history also lists the changes made to the parts of a record. On a budget line, for example:

- amounts, by year and budget column;
- analytics dimensions;
- allocations;
- links and attachments;
- contacts;
- linked applications, technologies and assets;
- tasks.

When someone deletes an analytics dimension or value, the budget line history still shows the name recorded at deletion, if available.

On a budget column built with **Quantity and price**, the entry of a budget input also says what changed in the calculation, just above the change of amounts:

- each property that changed on a costed line: calendar, quantity, unit, unit price, price per, how often, days per month or period. The line is named by its description, or by its number when it has none. For example: "Costed line Consultant, calendar: France → Germany";
- the working days of a calendar, by calendar and year, when you use the lines again after a change to the calendar. For example: "Working days of France 2027: 218 → 217";
- the calendars a column copy could not keep, in the words of the copy preview.

A restored column lists them the same way. Older entries show them too.

On the other records, the history lists in the same way the links and parts they hold: budget lines, applications, assets, contracts, team members, contacts, dependencies, web links, embedded documents, attachments, tasks, deployments and criteria scores.

A link between a project or a request and an application, an asset or a budget line, or between an application and a budget line, shows in the history of both records, whichever of the two it was added to or removed from. A change of several links at once gives each linked record its own entry.

A task moved from one project, contract, budget line or incident to another shows in the history of both: removed from the first, with the record it went to, and added to the second, with the record it came from. When one of the two is a restricted incident you cannot see, the history of the other shows nothing of the move.

A change to an [interface job](interfaces.md#jobs) shows in the history of each interface that uses it. A message linked to a job, or unlinked, shows in the history of its own interface.

## Records you cannot read

An entry can name another record, for example a contract linked to the line. If you cannot open that record, the entry names it by its kind only, for example "a contract". A record deleted since then shows as "a deleted contract".

On a contract, a project or a request, a person with limited data access sees the budget lines outside their access as a count, without their names: "and 2 lines outside your access".

## Values the history does not show

- A change of the email, phone, mobile or notes of a contact reads as **Email changed**, **Phone changed**, **Mobile changed** or **Notes changed**. The value stays out of the history.
- The history of a person shows their name, email, job title, phones, company, department, status, account type, roles (the main role included) and data access. Their password, two-step verification, single sign-on identifier and sign-ins stay out of it; sign-ins are in the [Audit log](audit-log.md).
- The history of a role shows its name, description, each right with its level before and after, and the role a copy was made from.
- For long content, the entry says only that it changed: **Content changed** for the body of a knowledge document, **Working days changed** for the days of a working-day calendar, **Description changed**, **Purpose changed** or **Current situation changed** for the long texts of the other records.

## Settings pages { #settings-pages }

Most settings pages have a **History** button, last in their header. It opens the same side panel, with the changes made to the settings of that page only: who changed which value, and when.

- Anyone who can open the page can read its history, a person with read-only access included.
- Each entry shows the changed values before and after, in the words of the [Audit log](audit-log.md). A replaced secret, such as an API key, reads as replaced. Its value never shows.
- Users, roles and data access keep the history of each person and role (see above). A page that runs an operation, such as copying a budget, has no History button: the records it changes keep their own entries.

## Ask the assistant

[Kad](ai-assistant.md#tool-calls) reads the history of a record with the same rights as its page. Ask, for example: "Who changed the amounts of BL-12?" or "What changed on TEC-3 this year?" Kad answers from the History tab only: for a record without one, it says that Kadratis keeps no history for it.

## The full audit log

The history keeps to what a reader needs. The complete technical record of every change, across the whole workspace, stays in **Administration > Audit log**. See [Audit log](audit-log.md).
