# Freeze master data and copy yearly metrics

Two tools of [Budget settings](budget-operations.md) manage company and department metrics across fiscal years: **Freeze master data** and **Copy yearly metrics**. Use them to lock finalized numbers, to carry a baseline forward into next year's planning, or to check what is frozen and what is not.

The yearly metrics are the headcount, IT users and turnover of companies and the headcount of departments. They are master data, and the budget cycle freezes and rolls them forward, so the two tools sit with the other budget operations.

## Where to find it

- Module: **Budget management**
- Path: **Budget management > Settings**, section **Operations**, tiles **Freeze master data** and **Copy yearly metrics**
- Permissions:
  - Access to the budget (the Reader level on Budget or on Budget settings and operations), plus one of `companies:admin`, `departments:admin` or `budget_ops:admin`
  - The tiles are hidden from other users

Master data has no Administration entry of its own.

---

## Freeze master data

Use this tool to lock or unlock company and department metrics for a specific year. Freezing prevents accidental edits after data has been finalized. It is useful at year-end close, during audits, or before kicking off next year's budget cycle.

### How it works

1. Select the **Year** you want to manage (range covers the previous year through five years ahead)
2. Check the scopes you want to act on under **Data sources**: **Companies**, **Departments**, or both
3. Click **Freeze data** to lock. A confirmation names the year and the scopes, and says that their metrics can no longer be entered or changed until they are unfrozen. Confirm with **Freeze data**
4. Click **Unfreeze data** to unlock. It applies at once, without a confirmation

**Freeze data** acts on the checked scopes that are still editable, and **Unfreeze data** on the checked scopes that are frozen: each button is disabled when none of the checked scopes would change. A scope already frozen keeps the person and the date of its first freeze.

The outcome shows beside the buttons. Under the options, the page shows the state of each scope for the year:

- **Frozen by**, then the name of the person who froze it and the date: data is read-only for that year. **Frozen** alone when the person has no name
- **Editable**: data can still be modified

Each freeze and each unfreeze is recorded in the audit log. Freezing a scope that is already frozen records nothing.

### What freezing affects

Freezing locks the yearly metrics on the **Details** tab of Companies (headcount, IT users, turnover) or Departments (headcount). It does not affect:

- The Overview tab (name, description, and other general fields)
- OPEX or CAPEX lines

### Permissions

You need admin access on the relevant scope to freeze or unfreeze:

| Scope | Required permission |
|---|---|
| Companies | `companies:admin` or `budget_ops:admin` |
| Departments | `departments:admin` or `budget_ops:admin` |

If you are admin of one scope only, the other scope is greyed out. The freeze status of both scopes stays visible.

---

## Copy yearly metrics

Copy company and department metrics from one fiscal year to another. A built-in dry run lets you preview every row before committing, so you always know what will be overwritten.

### How it works

1. Select a **Source year** (where to read values from)
2. Select **Data sources**: Companies, Departments, or both
3. Select a **Destination year** (where to write values to)
4. If Companies is selected, pick which **Company metrics** to copy: any combination of Headcount, IT users, and Turnover
5. Click **Dry run** to generate a preview
6. Review the preview
7. Click **Copy data**, then confirm. The confirmation says how many existing values of the destination year the copy replaces

The options stay locked while the dry run or the copy runs.

The outcome shows beside the buttons and stays until you change an option or run a new dry run: how many values the copy wrote into the destination year (**5 values written into 2027.**), then the lines it skipped with their reason, or the reason the copy was refused. The preview goes once the copy has run, and **Copy data** stays disabled: run a new dry run to copy again.

### The preview

The dry run gives three numbers:

- **Total rows**: everything the operation evaluated
- **Ready to copy**: rows that will be written
- **Skipped**: rows left out, followed by their reasons and how many rows each one covers

Then come the first five rows, in the order of the page (by company or department, then by metric), with **and N more lines** below them and a link that opens the full table under the panel. Under the rows, a sentence says how many existing values of the destination year the copy replaces, or that it replaces none. A value that already equals the new one is not counted as replaced.

| Column | What it shows |
|---|---|
| **Type** | Company or Department (in the preview rows, only when both sources are selected) |
| **Name** | Entity name |
| **Metric** | Headcount, IT users, or Turnover |
| **Source value** | The value from the source year (full table only) |
| **Current destination** | The existing value in the destination year (if any) |
| **New value** | The value that will be written |
| **Status** | "Ready to copy" or the reason the row was skipped |

Rows are skipped when the source year holds no metrics for the company or department (**No data for source year**), or when writing them failed during the copy (**Failed to copy metrics**).

### Frozen data protection

You cannot copy data into a frozen year. If the destination year is frozen for Companies or Departments, an error banner appears and **Dry run** and **Copy data** are disabled. Unfreeze the destination year first with **Freeze master data**.

### Export

The export button at the end of the options downloads the preview as a CSV or Excel file: what the copy would do with the years, the sources and the metrics on screen. This is handy for offline review or sharing with colleagues before committing. Once the copy has run, the button is disabled: the table then shows what the copy did, which the preview no longer describes. The files the master data pages import are described in [CSV and Excel files](csv-files.md).

### Permissions

The same rules apply as for freezing:

| Scope | Required permission |
|---|---|
| Companies | `companies:admin` or `budget_ops:admin` |
| Departments | `departments:admin` or `budget_ops:admin` |

If you only have access to one scope, the other is greyed out in the Data Sources selector.

---

## Common scenarios

### Protecting finalized year-end data

Your 2025 budget is approved. Lock it so no one accidentally changes the numbers.

1. Open **Budget management > Settings > Freeze master data**
2. Select year **2025**
3. Check **Companies** and **Departments**
4. Click **Freeze data**, then confirm

All company and department metrics for 2025 are now read-only until you unfreeze them.

### Bootstrapping next year's budget

You want to start 2026 planning using 2025 headcount and turnover as a baseline.

1. Open **Budget management > Settings > Copy yearly metrics**
2. Set **Source Year** to **2025** and **Destination Year** to **2026**
3. Under **Data Sources**, select **Companies**
4. Under **Company Metrics**, select **Headcount** and **Turnover** (deselect IT Users if you do not need it)
5. Click **Dry run** and review the preview
6. Click **Copy data**, then confirm

All companies now carry 2025's headcount and turnover into 2026. Adjust individual values as needed.

### Making a correction to frozen data

You froze 2025 but spotted an error in one company's headcount.

1. Open **Budget management > Settings > Freeze master data**
2. Select year **2025**, check **Companies**, and click **Unfreeze data**
3. Edit the company's headcount in **Master Data → Companies → Details**
4. Return to **Freeze master data** and re-freeze 2025 Companies

---

## Frequently asked questions

**What happens if I try to edit a frozen year?**
The Details tab for Companies or Departments becomes read-only for that year. You will see a message indicating the data is frozen. Unfreeze to make changes.

**Does freezing affect OPEX or CAPEX lines?**
No. Freezing only locks yearly metrics (headcount, IT users, turnover) on Companies and Departments. OPEX and CAPEX lines are unaffected.

**Can I copy data to a frozen year?**
No. The Copy tool will show an error and disable the action buttons. Unfreeze the destination year first.

**What happens if the destination already has values?**
The copy operation overwrites them. The preview and the confirmation say how many values will be replaced, and the **Current destination** column shows each one.

**Can I undo a copy?**
No. Copy operations are not reversible. If you need a safety net, export the destination year's data to CSV or Excel before copying.

**Why are some rows skipped?**
Rows are skipped when the source year holds no metrics for the company or department, or when writing them failed during the copy. The **Skipped** number lists the reasons, and the **Status** column tells you which one applies to each row.

**Can I copy only specific companies or departments?**
No. The tool copies all entities for the selected scopes and metrics. For selective updates, use the export and import of the Companies or Departments pages instead.

**Does the copy create new companies or departments?**
No. It copies the metrics of the companies and departments that already exist. A company or department with metrics in the source year and none in the destination year gets them in the destination year. A company's metrics of a year always hold a headcount: when **Headcount** is not selected, the copy still writes the source year's headcount for such a company, and the preview shows that row among the rows ready to copy. A company or department with no metrics in the source year is skipped.

**Who can see freeze status?**
Anyone who can open this page, that is people with access to the budget who are admins of companies, departments or Budget settings and operations. Each admin freezes or unfreezes their own scope. The freeze of the budget columns has its own page, which readers of Budget settings and operations open read-only. See [Freeze / Unfreeze Data](budget-operations.md#freeze-unfreeze-data).

**Can I freeze future years?**
Yes. The year picker covers a range from last year through five years ahead. Freezing a future year is useful for locking approved budgets before the fiscal year starts.

---

## Tips

- **Always dry run first**: review the preview table before committing to avoid accidental overwrites
- **Freeze after approval**: lock data as soon as budgets are signed off to prevent drift
- **Unfreeze temporarily**: make your correction, then re-freeze right away
- **Copy early**: start the next planning cycle by copying current-year metrics forward, then adjust for expected changes
- **Check your permissions**: if a scope is greyed out, ask an admin to grant you the right access level
