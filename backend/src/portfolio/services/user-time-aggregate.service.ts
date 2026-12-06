import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

interface TimeEntryLike {
  user_id?: string | null;
  logged_at?: Date | string | null;
}

@Injectable()
export class UserTimeAggregateService {
  private normalizeDate(input?: Date | string | null): Date | null {
    if (!input) return null;
    const d = input instanceof Date ? input : new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  private getYearMonth(date: Date): Date {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  }

  /**
   * The `YYYY-MM-DD` key of a month, given as that text or as a Date (the first of the month on
   * its UTC calendar, the way `getYearMonth` builds it).
   */
  private monthKey(value: Date | string): string {
    if (typeof value === 'string') return value.slice(0, 10);
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-01`;
  }

  private getKey(entry?: TimeEntryLike | null): { userId: string; yearMonth: Date } | null {
    if (!entry?.user_id) return null;
    const loggedAt = this.normalizeDate(entry.logged_at ?? null);
    if (!loggedAt) return null;
    return { userId: entry.user_id, yearMonth: this.getYearMonth(loggedAt) };
  }

  async recalculateUserMonth(
    userId: string,
    yearMonth: Date | string,
    mg: EntityManager,
  ): Promise<void> {
    if (!userId) return;
    // A month never travels between the base and this service as a `Date`: the driver reads a
    // `date` column at the server's local midnight and writes a `Date` parameter with the local
    // offset, so on a server outside UTC the month lands on the day before. It comes in as
    // `YYYY-MM-DD` text (or as a Date instant from a `timestamptz`, keyed here) and leaves as
    // the same text for the `date` column.
    const key = this.monthKey(yearMonth);
    const year = Number(key.slice(0, 4));
    const month = Number(key.slice(5, 7));
    // The bounds compare `timestamptz` instants, which the driver preserves: a Date is the right
    // carrier there. The month itself is the text key above.
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 1));

    const projectEntries = await mg.query(
      `SELECT COALESCE(SUM(hours), 0)::numeric AS project_hours
       FROM portfolio_project_time_entries
       WHERE user_id = $1
         AND logged_at >= $2
         AND logged_at < $3
         AND tenant_id = app_current_tenant()`,
      [userId, start, end],
    );

    const projectTasks = await mg.query(
      `SELECT COALESCE(SUM(tte.hours), 0)::numeric AS project_hours
       FROM task_time_entries tte
       JOIN tasks t ON t.id = tte.task_id
       WHERE tte.user_id = $1
         AND tte.logged_at >= $2
         AND tte.logged_at < $3
         AND t.related_object_type = 'project'
         AND t.tenant_id = app_current_tenant()`,
      [userId, start, end],
    );

    const otherTasks = await mg.query(
      `SELECT COALESCE(SUM(tte.hours), 0)::numeric AS other_hours
       FROM task_time_entries tte
       JOIN tasks t ON t.id = tte.task_id
       WHERE tte.user_id = $1
         AND tte.logged_at >= $2
         AND tte.logged_at < $3
         AND (t.related_object_type IS NULL OR t.related_object_type <> 'project')
         AND t.tenant_id = app_current_tenant()`,
      [userId, start, end],
    );

    const projectHours = Number(projectEntries?.[0]?.project_hours) || 0;
    const projectTaskHours = Number(projectTasks?.[0]?.project_hours) || 0;
    const otherHours = Number(otherTasks?.[0]?.other_hours) || 0;

    const totalProject = projectHours + projectTaskHours;
    const total = totalProject + otherHours;

    if (total === 0) {
      await mg.query(
        `DELETE FROM user_time_monthly_aggregates
         WHERE tenant_id = app_current_tenant()
           AND user_id = $1
           AND year_month = $2::date`,
        [userId, key],
      );
      return;
    }

    await mg.query(
      `INSERT INTO user_time_monthly_aggregates (
         tenant_id, user_id, year_month, project_hours, other_hours, total_hours
       ) VALUES (
         app_current_tenant(), $1, $2::date, $3, $4, $5
       )
       ON CONFLICT (tenant_id, user_id, year_month)
       DO UPDATE SET
         project_hours = EXCLUDED.project_hours,
         other_hours = EXCLUDED.other_hours,
         total_hours = EXCLUDED.total_hours,
         updated_at = now()`,
      [userId, key, totalProject, otherHours, total],
    );
  }

  async recalculateForEntryChange(
    before: TimeEntryLike | null | undefined,
    after: TimeEntryLike | null | undefined,
    mg: EntityManager,
  ): Promise<void> {
    const beforeKey = this.getKey(before);
    const afterKey = this.getKey(after);

    if (beforeKey) {
      await this.recalculateUserMonth(beforeKey.userId, beforeKey.yearMonth, mg);
    }

    if (afterKey) {
      const isSame =
        beforeKey &&
        beforeKey.userId === afterKey.userId &&
        beforeKey.yearMonth.getTime() === afterKey.yearMonth.getTime();
      if (!isSame) {
        await this.recalculateUserMonth(afterKey.userId, afterKey.yearMonth, mg);
      }
    }
  }

  async recalculateForTask(taskId: string, mg: EntityManager): Promise<void> {
    const rows = await mg.query(
      `SELECT DISTINCT user_id,
              to_char(date_trunc('month', logged_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS year_month
       FROM task_time_entries
       WHERE task_id = $1
         AND user_id IS NOT NULL`,
      [taskId],
    );

    for (const row of rows) {
      // The month as it leaves the base, in text: a `date` column read as a Date lands on the
      // day before on a server outside UTC.
      await this.recalculateUserMonth(row.user_id as string, row.year_month as string, mg);
    }
  }
}
