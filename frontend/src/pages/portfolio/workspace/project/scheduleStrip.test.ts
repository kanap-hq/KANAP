import { describe, expect, it } from 'vitest';
import { scheduleStripLayout, stripDay } from './scheduleStrip';

// The planned dates alone: first 8 Mar 2027, last 30 Jun 2027, a span of 114 days and a margin of
// half a month (15 days, more than 5 % of the span). The axis runs from the month of 21 Feb to the
// end of the month of 15 Jul: 1 Feb 2027 to 1 Aug 2027, 28 + 31 + 30 + 31 + 30 + 31 = 181 days.
const AXIS_DAYS = 181;
const pct = (days: number) => (days / AXIS_DAYS) * 100;

describe('scheduleStripLayout', () => {
  it('places the planned bar on an axis in months bounded by the dates', () => {
    const layout = scheduleStripLayout({ plannedStart: '2027-03-08', plannedEnd: '2027-06-30', today: '2026-12-12' }, 'en');
    expect(layout).not.toBeNull();
    expect(layout!.start).toBe(stripDay('2027-02-01'));
    expect(layout!.end).toBe(stripDay('2027-08-01'));
    // 8 Mar is 28 + 7 = 35 days after 1 Feb; 30 Jun is 114 days after 8 Mar.
    expect(layout!.planned!.left).toBeCloseTo(pct(35), 10);
    expect(layout!.planned!.width).toBeCloseTo(pct(114), 10);
    expect(layout!.months.map((month) => month.label)).toEqual(['Feb 2027', 'Mar', 'Apr', 'May', 'Jun', 'Jul']);
    expect(layout!.months[1].left).toBeCloseTo(pct(28), 10);
    // Today (Dec 2026) is off the axis: it is not drawn and does not stretch it.
    expect(layout!.today).toBeNull();
  });

  it('places every mark the project has', () => {
    const layout = scheduleStripLayout({
      plannedStart: '2027-03-08',
      plannedEnd: '2027-06-30',
      baselineStart: '2027-03-01',
      baselineEnd: '2027-05-31T00:00:00.000Z',
      notBefore: '2027-03-01',
      deadline: '2027-07-15',
      actualStart: '2027-03-08',
      today: '2027-04-01',
    }, 'en')!;
    // First 1 Mar, last 15 Jul: the same axis, 1 Feb to 1 Aug.
    expect(layout.start).toBe(stripDay('2027-02-01'));
    expect(layout.end).toBe(stripDay('2027-08-01'));
    expect(layout.baseline!.left).toBeCloseTo(pct(28), 10);
    expect(layout.baseline!.width).toBeCloseTo(pct(31 + 30 + 30), 10);
    expect(layout.notBefore).toBeCloseTo(pct(28), 10);
    expect(layout.deadline).toBeCloseTo(pct(28 + 31 + 30 + 31 + 30 + 14), 10);
    expect(layout.actualStart).toBeCloseTo(pct(35), 10);
    expect(layout.today).toBeCloseTo(pct(28 + 31), 10);
  });

  it('draws nothing for a date that is not set', () => {
    const layout = scheduleStripLayout({ plannedStart: '2027-03-08', deadline: '2027-06-30', today: '2027-04-01' }, 'en')!;
    // A planned start without its end draws no bar, yet bounds the axis.
    expect(layout.planned).toBeNull();
    expect(layout.baseline).toBeNull();
    expect(layout.notBefore).toBeNull();
    expect(layout.actualStart).toBeNull();
    expect(layout.deadline).not.toBeNull();
    expect(layout.start).toBe(stripDay('2027-02-01'));
  });

  it('has no strip without any date', () => {
    expect(scheduleStripLayout({ today: '2027-04-01' }, 'en')).toBeNull();
  });

  it('labels every quarter on an axis of several years', () => {
    const layout = scheduleStripLayout({ plannedStart: '2026-01-01', plannedEnd: '2028-12-31', today: '2027-04-01' }, 'en')!;
    const months = layout.months.map((month) => month.label);
    expect(months[0]).toBe('Jan 2026');
    expect(months).toContain('Apr');
    expect(months).not.toContain('Feb');
  });
});
