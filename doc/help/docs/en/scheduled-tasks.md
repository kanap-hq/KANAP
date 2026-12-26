# Scheduled Tasks

The Scheduled Tasks page lists every recurring background job Kadratis runs on a cron schedule: cleanups, periodic syncs, summary emails, retention enforcement, and so on. From here you can pause a job, change when it runs, trigger it on demand, and inspect the history of every recent execution.

## Where to find it

- Module: **Administration**
- Path: **Administration → Installation → Scheduled tasks**
- Route: `/admin/installation/scheduled-tasks` (the former address `/admin/scheduled-tasks` leads there)
- Access: on an on-premise installation, the **Administrator** role with access to all data; on the hosted service, the platform administrator, on the platform host. Anyone else sees the access denied page.

## The task list

The page is a single table that auto-refreshes every 15 seconds, so you can leave it open while watching a job complete.

**Columns**:

- **Name**: the internal identifier of the task (for example `purge-stale-conversations`), with a short summary of what the task does under it
- **Schedule**: the cron expression, in a field you can edit. Common patterns are spelled out under the field ("Daily at 3 AM", "Every 15 minutes", "Sundays at 4 AM").
- **Enabled**: turns the task on or off without changing the schedule
- **Last run**: when the task last started, with how long it took under it (`ms`, `s`, or `m` depending on length)
- **Status**: coloured indicator for the last run (**Success**, **Failed**, **Running**, or **Never run**)
- **Actions**: per-row controls (see below)

Changes save by themselves. The top of the page says **Saving…** then **Saved**, or **Not saved** when a change was refused.

### Editing a schedule

Type a standard 5-field cron expression (`minute hour day-of-month month day-of-week`) in the **Schedule** field.

- The schedule is saved a moment after you stop typing, when you leave the field, or when you press **Enter**.
- An expression the server refuses is not saved: the reason shows under the field, and the field shows the previous schedule again. The task keeps running on it.
- An empty field is not saved.

When the expression matches a known pattern, the plain-English label appears under the field.

### Enabling and disabling a task

Flip the **Enabled** switch to pause or resume a task. Disabled tasks stop running on the cron schedule but can still be triggered manually from the Actions column. If the change cannot be saved, the switch goes back to its previous position and the reason shows under the task name.

### Running a task on demand

The **Run now** action (play icon) triggers the task immediately, regardless of the schedule. A confirmation appears at the bottom of the screen and the row updates as soon as the run starts and completes. If the task cannot be started, the reason shows above the table.

This is the right control for:

- Validating a fix you just deployed
- Forcing a sync after a data import
- Smoke-testing a job before re-enabling it

### Viewing the run history

The **View history** action (clock icon) opens a dialog with the recent runs of that task.

Each run row shows:

- **Started**: when the run began
- **Status**: Success, Failed, or Running
- **Duration**: how long the run took
- **Details**: a short structured summary on success, or the error message on failure. Long error messages are truncated in the table; the full text is preserved in the underlying record.

Pagination appears below the list when there are more than 20 runs. **Close**, the X icon in its header or **Escape** closes the dialog.

## Tasks of the external feeds

The `vulnerability-feed` task (the NVD, the CVE.org list and the fixes announced by vendors) and the `vulnerability-signals` task (CISA, ENISA and EPSS) are always listed, on an on-premise installation too. While the vulnerabilities are off in [External feeds](external-feeds.md), a run of either task, scheduled or with **Run now**, ends at once as a success whose details say the vulnerability feed is turned off, and reads nothing.

## Tips

- **Pause before debugging**: when a task is misbehaving, disable it first so it stops re-running while you investigate. Use **Run now** to test fixes without waiting for the next scheduled tick.
- **Read the run details**: failures often include enough context (record counts, error messages) to point at the root cause without diving into server logs. Open the run history before SSH'ing into a server.
- **Use plain-English checks**: if a schedule label does not match what you expect, the cron expression is probably wrong. The friendly translation only kicks in for known patterns, so an unfamiliar label is a useful sanity check on your own typing.
