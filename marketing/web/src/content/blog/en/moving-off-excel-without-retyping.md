---
title: "Moving off Excel without retyping: your files in Kadratis in 15 minutes"
description: "The IT department's application inventory, budget and contracts live in Excel workbooks. Kad, the Kadratis AI agent, reads these files unchanged, matches any duplicates and shows you everything before writing. The step-by-step guide."
date: 2026-12-09
topic: guides
features: [ai, it-landscape, budget]
author: Friedrich
authorRole: Founder, CIO
draft: false
translationKey: moving-off-excel-without-retyping
---

The application inventory, the budget, the contracts: in most IT departments, this data lives in Excel workbooks, often for years. It is the first objection to trying an IT governance tool: "everything is in Excel, we are not going to retype it all".

With Kadratis, there is nothing to retype and nothing to reformat:

- Kad, the Kadratis AI agent, reads your file as it is, with your column names.
- It imports it, or gives you back a clean workbook in the Kadratis format.
- Duplicates and misspelt names are matched to existing records, if you have already started entering data.
- The whole file is checked before anything is written.
- Excel can remain a working tool: you export, edit, and import again.

This guide follows these steps in order, with a recommended loading order to get started.

## Kad reads your file

![In Kad, an application inventory with home-made headers attached to the question "Import these applications.", Kad's answer and its preview: each import column with the file column it reads, its confidence and the number of values read.](/screenshots/blog/kad-import-inventory-2026-12-06.png)

An import usually starts with a thankless job: download the tool's template, rename its columns, change the date format, translate the list values. Kad does this work for you.

**Attach the workbook to the conversation.** With the paperclip, by drag and drop or by pasting, then ask: "Import these applications". Kad reads Excel workbooks (.xlsx) and CSV files.

**Interpreting the columns.** Kad maps "Nom appli", "Éditeur", "Resp. métier" or "Mise en prod" (the French headers of our demo file) to the import columns, whatever their name, order and language. Its preview shows, for each import column, the file column it reads, Kad's **Confidence** and the number of values read. It also lists the columns left aside, the values it could not read and its **Assumptions**.

**Values are converted.** A date written 01/03/2027, an amount written 12 280,50, a yes or a no, a status written in French or in English, a country written by its name: each cell is read the way the import expects it.

**The AI model does not receive the whole file.** It sees the headers, the type of each column, the first ten rows and the values that repeat. Reading all the rows and checking them is then done by the application, not by the model.

See [Importing a spreadsheet](https://doc.kadratis.com/ai-assistant/#importing-a-spreadsheet) in Kad's page of the manual.

## Import right away or get the converted file

Kad's preview has two ways out.

**Approve** runs the import with your own rights: Kad writes nothing you could not write yourself. The preview then shows what was created and updated, and the **History** tab of each record shows a change made by Kad on your behalf.

**Download file (.xlsx)** gives you back your file converted to the Kadratis format: the import columns, your values as the import reads them, one row per row of your file. This is useful when the file still has to be completed or reviewed by someone else: you finish it in Excel, then import it with the list's **Import** button.

**Eighteen lists can be imported this way**: applications, assets, projects, requests, tasks, incidents, budget lines, contracts, suppliers, contacts, companies, departments, cost centers, accounts, analytics dimension values, business processes, working-day calendars and technology links.

**The manual import path is still there.** Each list has its **Import** button, with **Download template**. The main ones also offer **Download an example**: a workbook filled with examples, with a notes sheet that says what each column accepts.

## Duplicate detection

![The rest of the conversation, "Dell is Dell Technologies and Generix is Generix Group. Link them.", and the new preview: the two suppliers matched with Undo, two applications that look like existing applications with their three choices, and the Approve, Reject and Download file (.xlsx) buttons.](/screenshots/blog/kad-import-lookalikes-2026-12-06.png)

A file kept by hand writes "Dell" here and "Dell Technologies" there, forgets an accent, names a cost type in English. Imported as is, it creates duplicate suppliers and applications.

**Names are matched to existing records.** A name written with different capitals or different accents finds its record: "Fromagerie Leger" for "Fromagerie Léger". For a name written differently, such as "Dell" for "Dell Technologies", Kad suggests the existing record, on its own or when you tell it to, and the preview flags this match with **Proposed by Kad**.

**Every match can be undone.** The check lists them under **N values matched**, with **Undo** on each one. Once undone, the name is read as a new value.

**A record already there is not created twice.** An application or a budget line in the file that looks like an existing record is left out by default. The preview lists it under **Looks like an existing application**, and you choose for each one, or for all of them: leave it out, **Create anyway** or **Update APP-12**. A file imported twice creates nothing: the preview says "Nothing to import."

See [Names of records](https://doc.kadratis.com/csv-files/#names-of-records) in the manual.

## Everything is checked before writing

The fear, with an import, is the half-done load: two hundred rows created, an error on row 201, and a repository to clean up.

**The check reads the whole file.** It is the same with Kad (**Import check**) and with the list's **Import** button (**Preflight check**). It counts the rows to create, to update and unchanged, and the values that will be cleared.

**Each error gives its row and its column.** The number is the row number in your file. With Kad, tell it what a value refers to, or fix the file and attach it again: it prepares a new preview.

**All or nothing.** A file with a single error loads nothing, and nothing is written before your approval.

**An ambiguous reading is flagged.** `01/03/2027` is January 3 in English and 1 March in French. When a date or an amount can be read two ways, the check says how it read the file, with a button to change the reading.

See [CSV and Excel files](https://doc.kadratis.com/csv-files/) in the manual.

## The budget in a single workbook

![The check of a budget workbook through the list's Import button, Create missing suppliers ticked: six rows to create, a warning about an account that expects quantity and price entry, and two matched values, "Logiciel" for Software and "Matériel" for Hardware.](/screenshots/blog/budget-file-check-2026-12-06.png)

The budget is the IT department's most worked-on file: one row per expense, one column per year or per month.

**A single file for OPEX and CAPEX.** The `nature` column gives the type of each row. Amounts are given as annual totals or month by month, for the five budget columns: budget, revision, forecast, actuals and expected landing (by default; the columns can be configured).

**Missing suppliers are created during the load** if you tick **Create missing suppliers**, only once for two spellings of the same name. New analytics dimension values are created too, and a value written in another language is matched: `Hardware` for `Matériel`.

**Out-of-the-ordinary values are flagged.** An amount ten times higher or lower than that of comparable lines, a start date later than the years of the amounts, a currency that is not the paying company's, an amount on an account that expects quantity and price entry. These are warnings: the load is still allowed.

**What the file does not create.** Companies, accounts, cost centers and users must exist before the load. An unknown value is a row error, which says where to add it.

See [Load a budget from a spreadsheet](https://doc.kadratis.com/budget-file/) in the manual. Once the lines are loaded, the [Building the IT budget](/blog/opex-expected-landing) series takes over.

## Excel remains a working tool

Importing is not a one-way trip. Many budget reviews happen in a spreadsheet, and there is no reason for that to change.

**Export, edit, import again.** Every list can be exported to CSV or Excel. On the way back, Kadratis compares each cell of the file with what it holds and writes only what has changed. A file exported then imported again as is changes nothing.

**One rule for every cell.** An empty cell keeps the stored value. A `-` on its own clears it. A column missing from the file is never written: a file can hold only the reference of the records and the columns to change.

**Changes made in the meantime are flagged.** If someone changed a budget line after your export, the check lists it under **Changed since the export**, with its author and date.

**Everyone within their scope.** A person whose access is limited to one company or one cost center exports the lines they see and changes only those within their scope. A subsidiary works on its file without seeing the group budget.

See [Empty cells and `-`](https://doc.kadratis.com/csv-files/#empty-cells-and-clearing) in the manual.

## Fifteen minutes, in what order

A budget line usually refers to a company, an account and a supplier. So it is more efficient to load in a certain order.

**For a small team, four steps:**

1. **The chart of accounts.** Enable a standard chart template (they are preloaded when your workspace is created), or import your own chart of accounts.
2. **The companies.** A first company is created automatically with your workspace.
3. **The budget file**, with **Create missing suppliers** ticked.
4. **The application inventory**.

**A larger organization** adds, before the budget, the users, the cost centers, the suppliers and the analytics dimension values.

**Fifteen minutes, for what?** For one file: attach it, review the preview, approve. On our demo inventory of twelve applications, Kad returns its preview in under twenty seconds; the rest of the quarter of an hour is your review. Taking over the whole repository of a group takes longer, but that time goes into deciding (which duplicate to keep, which account to use), not retyping.

**Every import leaves a trace.** The audit log records the file name and the number of rows, and the **History** of each record says who created or changed it, and when.

See [Loading a whole budget](https://doc.kadratis.com/budget-file/#loading-a-whole-budget) in the manual.

## The limits

- **Supported formats.** `.xlsx` workbooks and CSV files. An old `.xls` file or an OpenDocument `.ods` sheet is refused, with a message that says how to save it again.
- **A single sheet.** Kadratis reads only the first sheet of the workbook, and the check says which one.
- **Size.** 20,000 rows per file, and 5 MB for a file attached to Kad.
- **Rights.** You need the right to import into the list, usually the module's Admin level. Without it, Kad names the missing right and prepares no preview.
- **Without Kad.** Users import from the usual interface, with the Import button.
- **Without import.** Locations, interfaces and connections are entered on screen. This remains the fastest solution for a few dozen entries and will get you familiar with the Kadratis interface.
- **Quantity and price.** The budget file holds the totals and the months. Lines calculated by quantity and price are entered in the line's **Budget** tab.

## To try it

Take one of your workbooks, attach it to Kad and read the preview: nothing is written before your approval. A free 14-day trial of our hosted version is enough, with the sample data of the fictional Fromage & Co group to see matching at work. Kadratis is fully open source: it can also be installed for free on your own servers.
