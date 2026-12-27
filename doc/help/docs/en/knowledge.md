# Knowledge

Knowledge is Kadratis's document workspace for policies, procedures, technical notes, reference material, and the documentation that needs to stay connected to real work. It combines free-form writing with governance features such as templates, ownership, review, version history, and relations to applications, assets, projects, requests, and tasks.

Unlike a file share, Knowledge is not just a place to store documents. The important design choice is that every article can be classified, reviewed, versioned, exported, and linked to operational objects across the platform. That makes the article easier to find and gives it context when people open it from another workspace.

## Where to find it

- Module: **Knowledge**
- Permissions:
  - `knowledge:reader` lets you open and read documents
  - `knowledge:member` lets you create, edit, comment, organize folders, and manage document metadata
  - `knowledge:admin` adds library administration and cross-library moves

If you can read a document but cannot edit it, the workspace stays available in read-only mode.

## How Knowledge is organized

Knowledge is built around four layers of organization: libraries, folders, document types, and relations.

### Libraries

Libraries are the highest-level containers. They separate document populations that should be managed differently.

Typical patterns:
- Use a regular library for your team's working knowledge base.
- Use the **Templates** library for reusable document starters.
- Use the **Managed Docs** library for documents that originate from another workspace and remain partly controlled there.

Consequences of the library choice:
- Knowledge opens on **All libraries**.
- The library or folder chosen in the tree on the left sets which documents you see and where new documents are created.
- In a normal library, documents behave like standard knowledge articles.
- In **Templates**, published documents become reusable starting points for new articles and are grouped by document type in the template picker.
- In **Managed Docs**, articles may still be readable and editable, but some metadata is controlled by the source workspace rather than from Knowledge itself.

Anyone with `knowledge:member` can create a library with **New library**, the + icon above the tree, and becomes its owner. **Manage library**, the icon on the library's row, opens its settings: name, owner, access and deletion. It is there for the library's owner and for administrators. Built-in libraries do not have it.

The default library (the first one in the tree) cannot be deleted. A built-in library cannot be deleted either, nor the last library you can use: create another one first.

### Restricted libraries

By default, every library is open to anyone with the `knowledge` permission. A library administrator can switch a library to **Restricted** access from the library settings dialog. Restricted libraries are marked with a small lock icon next to their name in the tree.

In a restricted library:

- Only the library owner, the people listed as **Readers**, and the people listed as **Writers** can see the library and its documents.
- Readers can open and read articles inside the library but cannot edit them.
- Writers can read and edit articles. Writers also need the standard `knowledge:member` permission to actually create or modify documents.
- The owner can always read and manage the library.
- Switching from **Restricted** back to **Default** clears the reader and writer lists. The dialog asks for confirmation before discarding the membership.

Use restricted libraries for sensitive content (security procedures, HR documents, executive material) where you want fine-grained access control inside Knowledge instead of relying only on global roles.

Restricted libraries also bound what an AI agent can read. When an administrator scopes an agent to a chosen set of libraries in its **Knowledge and web sources** settings, that choice is combined with the libraries the configuring administrator can already read: an agent never sees more than the person who set it up. A restricted library the administrator cannot access stays invisible to the agent as well.

### Folders

Folders organize documents inside a library. They are not cosmetic: they shape how users browse the library and how teams maintain a shared structure over time.

Important behavior:
- Folders exist inside one library. They are not shared across libraries.
- Choosing a folder lists its documents and those of its subfolders.
- The icons on a folder's row in the tree create a subfolder, rename the folder or delete it. The one on a library's row creates a folder at its top level. They show on the chosen row and on the row you point at, in the libraries you can write in.
- Folders can be nested to create a browsing structure.
- Deleting a folder does not delete its documents. Documents move back to **Unfiled** instead.
- A folder with subfolders cannot be deleted: Kadratis says so before asking you to confirm. Move or delete its subfolders first.

Use folders for stable subject areas, not for temporary workflow states. Status and workflow already exist for that.

### Scope filters

The top-level scope filter changes which documents are listed:

- **My docs** focuses on documents you own.
- **My team's docs** focuses on documents owned by your team.
- **All docs** removes the ownership scope and shows the full population you are allowed to see.

If you are not assigned to a team, the team scope is unavailable. The page opens on **All docs**, and your last scope choice is remembered, which is convenient when it matches your normal working mode and slightly confusing when you forget you changed it yesterday.

### Templates and document types

Templates are ordinary Knowledge documents stored in the **Templates** library and published for reuse. Creating a document from a template copies the published content of the template into a new article and preserves the template reference.

Document types matter because they:
- classify the article for filtering and reporting
- group templates in the creation picker
- help readers understand what kind of document they are opening

One subtle but important behavior: if a document was created from a template and you later change its document type to a different type, the template link is cleared. That prevents the article from pretending it still follows a template it no longer matches.

Administrators open **Manage types**, the icon on the row of the **Templates** library in the tree, to change the document types. Each change saves by itself, and the bottom of the dialog says when it is saved.

- **Add a type** adds a row at the bottom, with the cursor in its name. The type is created once its name is saved; a row left empty is never created. A name another type already has is refused.
- Name, description and order save when you leave the field, or a moment after you stop typing. **Stop offering** saves at once: the type stays on the documents that have it and is no longer proposed for new ones.
- A built-in type keeps its name, shown with **Built-in**; its description and order still change. Built-in types are always offered, because Kadratis uses them itself. The default type is marked **Default**.
- The delete icon removes a type that no document uses, without a question. A type that documents use cannot be deleted: Kadratis says how many documents use it and offers to stop offering it instead. Built-in types have no delete icon.
- **Close** or Escape sends what is still waiting first. When a change is refused at that moment, the dialog stays open, the field shows its saved value again and the reason shows under it. A refusal already shown holds nothing back: **Close** or Escape closes the dialog and leaves the refused value behind.

Every change to a document type is recorded in the audit log.

### Managed documents

Some Knowledge articles are created from Requests, Projects, Applications, Assets, Tasks, or Incidents. These appear as **Integrated** documents, grouped in the **Managed Docs** library by the workspace they come from.

Managed documents keep the writing experience inside Knowledge, but the source workspace continues to control part of their metadata. In practice, that means:
- status may be controlled by the source object
- folder placement may be fixed by the source workspace
- document type or template may be fixed
- direct relations may be read-only in Knowledge
- the Knowledge review workflow is not available for these documents
- managed documents cannot be moved out of Knowledge or deleted from the Knowledge list

This protects the link between the document and the operational record that owns it.

Access follows the source object as well. Anyone who can edit an application, an interface, a project or a request can edit its managed documents from that record, without a Knowledge permission. The clearest case is the **Incidents** folder: an incident review can only be opened by someone who is allowed to see that incident, whatever their Knowledge permissions are, it becomes read-only once the incident is closed or cancelled, and it disappears from lists, search, exports and the assistant for anyone excluded from a restricted incident. See [Incidents](incidents.md).

## Working with the Knowledge list

The main Knowledge page is a document register with navigation and organization tools around it.

### What the list shows

The default grid focuses on document identity and governance:

- **Ref**: the permanent `DOC-{number}` reference
- **Title**
- **Status**
- **Type**
- **Version**
- **Owner**
- **Folder**
- **Updated**

**Additional columns** (hidden by default, available via the column chooser):
- **Template**: shows the template the document was created from, if any
- **Library**: appears automatically when **All libraries** is chosen in the tree, and can be shown manually otherwise

### Search, filters, and browsing

The tree on the left says where you are. It stays there during a search, and one of its rows is chosen:

- **All libraries** lists every document you can read.
- A library lists all its documents, including those in its folders. Choosing a library opens it, and one library is open at a time. Its arrow opens or closes it without choosing it.
- **Unfiled**, under the open library, lists its documents that have no folder.
- A folder lists its documents and those of its subfolders.

When you open Knowledge from the menu, the first library is chosen. The title above the list gives the chosen place and the number of documents listed. On a phone, the tree is above the list: the arrow next to **Libraries** opens and closes it.

The search field at the top of the list covers every library you can read. As soon as you search, the tree moves to **All libraries**:
- Type words from the title, the summary or the text, or a reference such as `DOC-12`. The number alone works too. The search reads the published text: words written in unpublished changes are found once they are published.
- Choose a library, **Unfiled** or a folder in the tree to keep only the results found there. Your text stays in the field, and changing it keeps your choice.
- The **Library** and **Folder** columns show where each result is filed.
- **My docs**, **My team's docs** and the column filters still apply.
- Clear the field to return to the place you had before the search. If you chose a place during the search, you stay there.

The columns **Status**, **Type**, **Owner**, **Folder**, **Template** and **Library** have a filter with checkboxes. Choosing a place in the tree clears the filters of the **Library** and **Folder** columns and keeps the others.

### Moving documents and folders

To move a document, drag it by the handle at the start of its row and drop it in the tree, on a folder or on **Unfiled**. If several documents are selected, they move together. This also works during a search and in **All libraries**. The handle is grayed out on a document you cannot move.

To move a folder, drag it in the tree onto another folder. Drop it on **Unfiled** or on the name of its library to put it at the top level.

To move to another library, drop the document or the folder on the name of that library, or on one of its folders when the library is open. A window opens so that you can choose the destination folder and confirm. These moves have conditions:
- they require the `knowledge:admin` permission
- you need the right to write in both libraries
- managed documents cannot be moved
- nothing can be dragged into or out of the **Templates** library
- nothing can be moved into the **Managed Docs** library

Moving a folder changes the tree for everyone who uses the library.

### List actions

- **New document**: creates a blank document in the library or folder chosen in the tree. In **All libraries**, it goes to the first library you can write in, with no folder. The arrow next to it also offers to start from a published template
- **Move**: moves selected documents to a different folder or library
- **Delete**: permanently removes selected documents (admin only; unavailable for managed documents). Before anything is deleted, the confirmation lists the documents kept, with the reason
- **Manage types**: the icon on the row of the **Templates** library in the tree, for administrators; opens the list of document types

## Creating and shaping a document

New articles can start in two ways:

- **Blank document**: best when you already know the structure you need
- **From template**: best when the team wants consistent sections, language, or review expectations

When you create from a template, the template content is copied into the new document. From that point on, the new article is independent. Updating the template later does not rewrite existing documents.

A new document opens with its title to type at the top of the page. Press Enter or Tab to create the document and start typing its text. The document opens ready to write, with the formatting bar, the header buttons and the properties panel. **Create** does the same as Enter. Once the document is created, **Create** becomes **Done**: click it to save and return to where you started, or to the library. Click **Cancel** to delete the document instead. Kadratis asks first when you entered more than the title. **Cancel** is refused once another person has changed it, commented on it, asked for its review or started writing in it, once another document cites it, or once a relation is added after its creation, even by you. On any document you can edit, click the title to change it. The title of a managed document cannot be changed here.

The page keeps the text in the center and the properties in a panel on the right: see [The document page](#the-document-page).

Core properties include:
- **Title**: the primary label readers will search for and cite
- **Status**: the lifecycle of the article
- **Folder**: where the article lives within its library
- **Type**: what kind of document it is
- **Based on template**: the template lineage, when relevant
- **Summary**: a short description for context

Once the document is created, the full document governance model becomes available. That is when you can manage contributors, classifications, relations, comments, and version history against a stable document reference.

### Status and what it means

Status is not decoration. It tells readers how seriously they should treat the article.

| Status | Meaning | Practical consequence |
|--------|---------|-----------------------|
| **Draft** | Work in progress | Suitable for authorship and internal iteration |
| **In Review** | Under formal review | Editing is blocked while the workflow is active. A published document stays **Published** during its review, with **In Review** beside it |
| **Published** | Approved for normal use | Best choice for content people should rely on |
| **Archived** | Kept for record | Usually still useful for history, not for active guidance |
| **Obsolete** | Superseded or no longer valid | Readers should not follow it as current practice |

AI agents read and cite published documents only. Kad reads every document you can open and gives the status of a document it cites that is not published. Changes you have not published yet follow their own rule: see [Published text and unpublished changes](#published-text-and-unpublished-changes).

Knowledge allows direct publishing even without a formal review workflow. That is useful for low-risk material, but it also means teams need discipline about when review is optional and when it should be expected.

## Writing and saving

Click in the text and write. The title and the properties work the same way: click the title, or a field of the properties panel, and change it. Opening a document, clicking in it, selecting or copying its text changes nothing.

- **Saving is automatic**, a couple of seconds after you stop typing. The state shows at the right of the header: **Saving…**, **Saved** or **Not saved**. When a save is refused, the reason shows under the title.
- **Ctrl+S** (**Cmd+S** on a Mac) saves at once.
- **When you leave the page**, what is still pending is saved first. If that save is refused, the page stays open and shows the reason. After the browser's Back button, you are already on the other page: a message there names the document and gives the reason.
- **When you close the window** with changes still pending, the browser asks you to confirm.

You can paste images in the text or insert them from the formatting bar. They are stored with the document. An image that comes from a web address is copied into the document, so it stays available if the original disappears.

### When several people open the same document

One person writes at a time, and everyone else can read.

- The document is reserved for you at your first change. It is released two minutes after your last change, or when you leave it. Your next change reserves it again, without anything to click.
- While another person is writing, a message under the title says who. The text, the title, the properties and the links are read-only. The page checks the document every 10 seconds, shows what that person has saved, and lets you write again once the document is released.
- A page left open follows the document: a text saved or published elsewhere shows within 10 seconds, or as soon as you come back to the window or click in the text. A message near the text says so when the text you were in was replaced. If you had just started typing, what you typed goes on the latest text, at the same place. When that passage has changed too, it goes to the end of the same paragraph, or of the nearest one.

### Archived and obsolete documents

The title, the summary and the text of an archived or obsolete document are read-only. Its other properties can still be changed. To write in it again, choose another status.

## Published text and unpublished changes

A document that was never published is saved as you write it. Everyone who can open it reads your latest text.

On a published document, the title, the summary and the text change in two steps:

1. What you write is saved in a draft, kept beside the published text. **Unpublished changes** then shows under the title.
2. **Publish**, in the header, turns the draft into the published text and adds a version.

Until you publish:

- People who can edit the document open it on the draft. They read, edit and export that text. During a review, the people asked for a decision read the draft too.
- Everyone else reads the published text and does not see **Unpublished changes**. AI agents and new documents created from a template also keep the published text.
- The rest changes at once for everyone: folder, type, classification, contributors and relations.

**Publish** is there as soon as there is something to publish: a document with the status **Draft**, or unpublished changes. Kadratis saves what is pending first, and you can keep writing afterwards. On a document with the status **Draft**, choosing the status **Published** does the same. **Publish** is absent while you are still creating the document, during a review, while someone else is writing, and on a managed, archived or obsolete document.

**Go back to the published text**, under the title, removes the unpublished changes after a confirmation. They stay in the automatic saves of the [History tab](#history-tab).

If you change the status while there are unpublished changes:

- **Draft**: the unpublished changes become the text of the document, and everyone who can open it reads them. What you write next is read at once, until you publish again.
- **Archived** or **Obsolete**: readers keep the published text, and your changes stay unpublished. To publish them, choose the status **Published**.

Kadratis asks you to confirm before a status that shows these changes to every reader.

A managed document has no unpublished changes: what you write is read at once.

## Importing a Word document

You can import a Word document (`.docx`) into an existing Knowledge article. **Import** is in the header when you can write in the document. On a new document, it appears once the document is created.

How it works:

- Choose **Import** and select a `.docx` file from your computer.
- If the article already has content, a confirmation dialog asks whether you want to replace it. Choosing **Continue** overwrites the current markdown with the imported content.
- The Word content is converted to markdown and loaded into the editor. Images embedded in the Word file are extracted and stored as inline attachments, so you do not have to re-upload them manually.
- What you typed just before is saved first, and the text the import replaces is kept as an automatic save.
- The imported content is saved automatically, like any other change.

If someone else is writing in the document, the import is refused and a message under the title says who. Import the file again once the document is free.

Import warnings (for example, unsupported formatting that was simplified during conversion) appear briefly as a notification at the bottom of the screen.

Use the import feature when migrating existing Word documents into Knowledge. It is faster and safer than copy-paste, and it preserves embedded images automatically.

## Export formats

Knowledge articles can be exported as:

- **PDF**
- **DOCX**
- **ODT**

**Export** is in the header. It is available when the article has content. This is useful when:
- a document needs to circulate outside Kadratis
- a reviewer prefers Word-format markup
- a stable PDF snapshot is needed for sharing or recordkeeping

Export does not replace the live article. The Knowledge version remains the governed source, while exported files are distribution formats.

## Generating documents from chat

If the AI Assistant is enabled in your Kadratis, you can ask it to draft a Knowledge article for you from chat. The assistant prepares a preview that you review before anything is saved. Confirming the preview creates a real Knowledge document with the content, type, template lineage, and any relations you specified, exactly as if you had written it yourself.

Generated documents follow the same governance rules as hand-written ones: ownership, status, version history, and review workflow all apply.

Kad also changes an existing document, once you approve its preview. On a published document, a change of the title, the summary or the text goes into the unpublished changes, and the preview says so. Ask Kad to publish the document when it is ready: a second preview shows what the publication changes, and you approve it too. Kad needs the rights you need on the page. It publishes neither a managed document nor a document in review.

Kad reads the published text. When you can edit the document, Kad also reads its unpublished changes and names them as a draft. Assistants connected over MCP read the same and change nothing.

## Contributors and review workflow

Every document can have a structured contributor model:

- **Owner**: the accountable person for the article
- **Authors**: people who help maintain the content
- **Reviewers**: stage 1, they give an opinion
- **Approvers**: stage 2, their approval publishes the document

The owner matters operationally. Scope filtering is based on ownership, and a document without a clear owner is much more likely to become "important background material" that nobody updates.

### Review workflow

The review workflow is optional but deliberate:

- reviewers work first
- approvers act after the review stage is complete, and are notified at that moment
- approvers and reviewers can record decision notes; a note is required to request changes
- requesting changes ends the review and sends the document back for revision
- the note of the last request for changes stays in the properties panel, with its author and date, until the next review is requested
- the date of the last approved version stays in the properties panel

To start a review, click **Request review** in the header. A window opens with the reviewers and approvers of the document:

- Keep the people you want to ask, take out the others, or add someone.
- A person you add joins the document in that role. A person you take out stays on the document and is not asked.
- Choose at least one person. In a restricted library, choose people who can open the document.

The people you choose decide what the review does:

- **With approvers**: when all of them have approved, the document is published, with **Validated** under its title.
- **With reviewers only**: when all of them have approved, the review is completed and nothing is published. The person who asked for it receives an email. The properties panel shows **Review completed** with the opinions until the next review is requested.

During the review, a message under the title says that editing is disabled, and the properties panel shows the progress. The people asked for a decision write their note there and click **Approve** or **Request changes**. If the text has changed since they opened it, Kadratis asks them to read it again first. To stop the review and return to the text, click **Cancel review and edit** in the header.

A published document stays available to its readers during its review. Its status stays **Published**, and readers and AI agents keep the published text until the new one is published. **In Review** and the progress show to the people who can edit the document and to those asked for a decision. If changes are requested or the review is cancelled, the document stays published and keeps its unpublished changes. A document that is not published goes back to **Draft** when its review ends without an approval.

Important consequences:
- what is still being saved goes before the request: if a save is refused, the review is not requested and the page shows the reason
- a review cannot be requested while someone else is writing in the document
- archived and obsolete documents are not candidates for a new review request
- managed (integrated) documents do not use the Knowledge review workflow
- once review starts, normal editing is disabled until the review ends: every person asked has approved, changes are requested, or the review is cancelled

This makes review meaningful. If authors could keep editing the content during approval, the approved document would be a moving target, which is a splendid way to create arguments and a poor way to create documentation.

## The document page

The header stays in place while you scroll. On a phone, it scrolls with the page. On its left, the breadcrumb gives the library, the folders and the reference of the document. Click the library or a folder to open the list on it. On its right are the actions:

- **When you can write**: **Share**, **Import**, **Export**, **Request review** when a review is possible, and **Publish** when there is something to publish.
- **While you are creating the document**: **Share**, **Import**, **Export**, **Cancel** and **Done**.
- **When someone else is writing**: **Share** and **Export**. A message under the title says who is writing.
- **During a review**: **Share** and **Export**, and **Cancel review and edit** for the people who can edit the document.
- **When the document is archived or obsolete**: **Share** and **Export**.
- **When you can only read**: **Share** and **Export**. **Read only** shows next to the title. On a managed document, a message under the title gives the reason instead.

Under the title, one line gives the reference (click it to copy it), the status, the number of the last version, the owner and the date of the last update. **Integrated** marks a managed document, and **Validated** a document whose current text was approved in a review. When there are unpublished changes and you can edit the document, the line also shows **Unpublished changes** and **Go back to the published text**.

The page has four tabs: **Document** (the text), **Relations**, **Comments** and **History**. You can change tabs while you write without losing anything. After opening a record from **Relations**, the browser's Back button returns to that tab. On a new document, **Relations** and **Comments** open once the document is created.

### Text, formatting and contents

The formatting bar is above the text as soon as you can write, and stays in view while you scroll. It holds the styles, lists, links, emojis, images, tables, code blocks, highlighted notes and separators. The last button shows the text as Markdown source. In a code block, the bar shows the language of the code.

Type `/` in an empty paragraph to insert a heading, a list, a table, a highlighted note or a code block. Keep typing to narrow the list, choose with the arrows and Enter, or press Escape to close it.

On a wide page, **Contents** lists the first three levels of headings to the left of the text, from two headings on. Click a heading to go to it. The heading you are reading is marked.

With the keyboard:

- **Tab** indents a list item, and **Shift+Tab** moves it back. In a table, they move to the next or previous cell. In an ordinary paragraph, they do nothing.
- **Escape** leaves the text and goes to the first button of the header. **Tab** then moves to the next buttons. Press **Escape** again to return to the list.

### Properties panel

The panel on the right opens and closes with its vertical **Properties** tab, or with the P key when the cursor is outside a field. Kadratis remembers your choice. Drag the left edge of the panel to change its width.

To change a property, click its field. Each change saves by itself. When you can only read, the properties show as plain values.

- **Status, Type and Folder**
- **Classification**: the categories and streams of your organization's classification scheme. A document can have several.
- **Based on template**: the template shows only when the document comes from one, with a link to it.
- **Owner and Summary**
- **Authors, Reviewers and Approvers**: when you can only read them, a role nobody holds is hidden.
- **Workflow**: during a review, who requested it and when, the progress of each stage, the decisions and their notes. After a request for changes, the note stays here with its author and date until the next review is requested. After a review without approvers, **Review completed** and the opinions stay in the same way. The date of the last approved version and the recent activity follow. This part shows only during a review, after a request for changes or a completed review, or once a version has been approved.
- **Version**: the last three versions, with their number, date and note. **History** opens the full list in the History tab. This part is absent when the document has no version.

On a managed document, the source record controls the status, type, folder and template: they are read-only here.

### Relations tab

The Relations tab shows the records linked to the document, by type: applications, assets, projects, requests, tasks and incidents. Click a record to open it.

To link a record, click **Add** beside its type, then search for the record and choose it. To remove a link, point at the row and click the icon at its end: the record itself stays. Both are saved at once. On a managed document, the source record controls the links and they are read-only.

You see only the types of record you can read. The tab is absent when you can read none of them.

### Comments tab

The Comments tab shows what people wrote about the document: the comments, and the notes left with a review decision. Versions and changes are in the History tab. Use comments for review context, editorial clarification, or change rationale that should stay attached to the article. On a published document, these notes show only to the people who can edit it and to those asked for a decision.

You can comment as long as you are allowed to edit the document and nobody else is writing in it.

### History tab

The History tab has three parts:

- **Versions**: each version with its number, date and note. Everyone who can open the document sees them.
- **Automatic saves**: earlier states of the text, with their date, their author when known, and what caused the save. Only the people who can edit the document see them. This part is absent when there are none, and on a managed document.
- **Changes**: who changed what in the document, and when. See [Record history](record-history.md). Unpublished changes enter this list when you publish them.

The first version is the document as it was created. Each publication then adds one. A change of status adds one too when the title, summary or text has changed since the last version.

Kadratis makes an automatic save:

- before the first change of the text each time someone starts writing in the document. When you come back to your own text within ten minutes of an automatic save, that save is enough
- before a version or an automatic save is restored
- before a Word document is imported
- when a review is requested
- when you go back to the published text
- when a publication replaces a text that no version holds

A text that the last version or the last automatic save already holds is not saved again. Kadratis keeps the 20 most recent automatic saves of a document.

**Revert** puts back the title, summary and text of a version or of an automatic save. The text it replaces is kept as an automatic save. On a published document, what you restore goes into the unpublished changes: click **Publish** to make it the published text. On a document that is not published and has no unpublished changes, it becomes the latest version. On a managed document, it also becomes the latest version, without an automatic save. **Revert** is absent when you can only read the text: during a review, while someone else is writing, and on an archived or obsolete document.

## Relations and cross-workspace context

In its **Relations** tab, a document can be linked directly to:

- Applications
- Assets
- Projects
- Requests
- Tasks
- Incidents

Relations are not just tags. They control where the document appears elsewhere in Kadratis and how users discover it from operational workspaces.

Each type of relation shows only to people who can read its module: applications need the applications, assets the infrastructure, projects the projects, requests the requests, tasks the tasks, incidents the incidents. A type you cannot read is absent from the document, in Kad too, and saving the document leaves its links untouched. A Business Contributor adds only the projects, requests, applications and tasks they take part in.

Consequences of adding relations:
- the document becomes easier to find from the linked object
- readers opening the object get contextual documentation without having to search manually
- reporting and governance around the object become more complete

Consequences of poor relations:
- useful documents stay invisible outside Knowledge
- users create duplicates because they cannot find the existing article
- the same subject starts drifting across multiple documents

In related workspaces, Knowledge panels distinguish between:
- **Linked documents**: directly attached to the object
- **Related documents**: surfaced through context and provenance from connected work

That distinction matters. Direct links express an intentional relationship. Related documents express useful context, but not the same level of ownership.

## Good operating habits

- Use libraries for governance boundaries, folders for navigation, and relations for business context.
- Keep ownership current. A good article with the wrong owner is usually living on borrowed time.
- Use templates when consistency matters across teams.
- Use review for documents that drive decisions, controls, or repeatable processes.
- Mark outdated content as archived or obsolete instead of leaving readers to guess.
- Import Word documents when migrating existing content into Knowledge rather than copying and pasting, so that embedded images are preserved automatically.
- Reach for restricted libraries when access matters at the library level. Do not rely on folder layout to hide sensitive content.
