import { describe, expect, it } from 'vitest';
import { monthStep, scheduleStripLayout, stripDay } from './scheduleStrip';

// The planned dates alone: first 8 Mar 2027, last 30 Jun 2027, a span of 114 days and a margin of
// half a month (15 days, more than 5 % of the span). The axis runs from the month of 21 Feb to the
// end of the month of 15 Jul: 1 Feb 2027 to 1 Aug 2027, 28 + 31 + 30 + 31 + 30 + 31 = 181 days.
const AXIS_DAYS = 181;
const pct = (days: number) => (days / AXIS_DAYS) * 100;

/** Pixels between consecutive month labels, on a strip `width` wide. */
function labelGaps(layout: { months: Array<{ left: number }> }, width: number): number[] {
  return layout.months.slice(1).map((month, index) => ((month.left - layout.months[index].left) / 100) * width);
}

describe('scheduleStripLayout', () => {
  it('places the planned bar on an axis in months bounded by the dates, its last day included', () => {
    const layout = scheduleStripLayout({ plannedStart: '2027-03-08', plannedEnd: '2027-06-30', today: '2026-12-12' }, 'en', 800);
    expect(layout).not.toBeNull();
    expect(layout!.start).toBe(stripDay('2027-02-01'));
    expect(layout!.end).toBe(stripDay('2027-08-01'));
    // 8 Mar is 28 + 7 = 35 days after 1 Feb; the bar covers 8 Mar to 30 Jun, 115 days.
    expect(layout!.barKind).toBe('planned');
    expect(layout!.bar.span!.left).toBeCloseTo(pct(35), 10);
    expect(layout!.bar.span!.width).toBeCloseTo(pct(115), 10);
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
      today: '2027-04-01',
    }, 'en')!;
    // First 1 Mar, last 15 Jul: the same axis, 1 Feb to 1 Aug.
    expect(layout.start).toBe(stripDay('2027-02-01'));
    expect(layout.end).toBe(stripDay('2027-08-01'));
    expect(layout.baseline.span!.left).toBeCloseTo(pct(28), 10);
    expect(layout.baseline.span!.width).toBeCloseTo(pct(31 + 30 + 31), 10);
    expect(layout.notBefore).toBeCloseTo(pct(28), 10);
    expect(layout.deadline).toBeCloseTo(pct(28 + 31 + 30 + 31 + 30 + 14), 10);
    // The bar ends on 30 Jun, before the deadline: nothing is late.
    expect(layout.deadlineMissed).toBe(false);
    expect(layout.lateFrom).toBeNull();
    expect(layout.today).toBeCloseTo(pct(28 + 31), 10);
  });

  it('draws a project that has started from its actual start to its planned end', () => {
    // Started on 8 Dec 2026, planned 1 Mar 2026 to 29 Jan 2027, planned at launch 1 Mar to 31 Aug 2026.
    const layout = scheduleStripLayout({
      plannedStart: '2026-03-01',
      plannedEnd: '2027-01-29',
      baselineStart: '2026-03-01',
      baselineEnd: '2026-08-31',
      actualStart: '2026-12-08',
      today: '2026-12-12',
    }, 'fr', 1135)!;
    expect(layout.barKind).toBe('actualThenPlanned');
    // First 1 Mar 2026, last 29 Jan 2027 (334 days, margin 17): the axis runs from 1 Feb 2026 to
    // 1 Mar 2027, 365 + 28 = 393 days. 8 Dec 2026 is 303 + 7 = 310 days in; the bar holds 24 + 29 days.
    expect(layout.start).toBe(stripDay('2026-02-01'));
    expect(layout.end).toBe(stripDay('2027-03-01'));
    expect(layout.bar.span!.left).toBeCloseTo((310 / 393) * 100, 10);
    expect(layout.bar.span!.width).toBeCloseTo((53 / 393) * 100, 10);
    expect(layout.today).toBeCloseTo((314 / 393) * 100, 10);
  });

  it('bounds the axis by the dates it draws: a planned start left behind by the actual one is not drawn', () => {
    const layout = scheduleStripLayout({
      plannedStart: '2025-06-01', plannedEnd: '2027-01-29', actualStart: '2026-12-08', today: '2026-12-12',
    }, 'en')!;
    // First 8 Dec 2026, last 29 Jan 2027, margin 15 days: 1 Nov 2026 to 1 Mar 2027.
    expect(layout.start).toBe(stripDay('2026-11-01'));
    expect(layout.end).toBe(stripDay('2027-03-01'));
  });

  it('draws a finished project from its actual start to its actual end', () => {
    const layout = scheduleStripLayout({
      plannedStart: '2027-03-08', plannedEnd: '2027-06-30', actualStart: '2027-03-15', actualEnd: '2027-07-31', today: '2027-08-02',
    }, 'en')!;
    expect(layout.barKind).toBe('actual');
    // The planned dates are not drawn. First 15 Mar, last 31 Jul, margin 15 days: 1 Feb to 1 Sep,
    // 212 days. 15 Mar is 28 + 14 days in; the bar holds 17 + 30 + 31 + 30 + 31 days.
    expect(layout.start).toBe(stripDay('2027-02-01'));
    expect(layout.end).toBe(stripDay('2027-09-01'));
    expect(layout.bar.span!.left).toBeCloseTo((42 / 212) * 100, 10);
    expect(layout.bar.span!.width).toBeCloseTo((139 / 212) * 100, 10);
  });

  it('hatches the part of the bar after the deadline and marks the deadline missed', () => {
    // Bar 8 Mar to 30 Jun 2027 (115 days), deadline 31 May: late from 1 Jun, 85 days after the start.
    const late = scheduleStripLayout({ plannedStart: '2027-03-08', plannedEnd: '2027-06-30', deadline: '2027-05-31', today: '2027-04-01' }, 'en')!;
    expect(late.deadlineMissed).toBe(true);
    expect(late.lateFrom).toBeCloseTo((85 / 115) * 100, 10);
    // A bar ending on its deadline holds it.
    const held = scheduleStripLayout({ plannedStart: '2027-03-08', plannedEnd: '2027-06-30', deadline: '2027-06-30', today: '2027-04-01' }, 'en')!;
    expect(held.deadlineMissed).toBe(false);
    expect(held.lateFrom).toBeNull();
    // A bar that starts after the deadline is late from end to end.
    const after = scheduleStripLayout({ plannedStart: '2027-03-08', plannedEnd: '2027-06-30', deadline: '2027-03-01', today: '2027-04-01' }, 'en')!;
    expect(after.lateFrom).toBe(0);
    // An end given alone after the deadline misses it, with no bar to hatch.
    const alone = scheduleStripLayout({ plannedEnd: '2027-06-30', deadline: '2027-05-31', today: '2027-04-01' }, 'en')!;
    expect(alone.deadlineMissed).toBe(true);
    expect(alone.lateFrom).toBeNull();
  });

  it('marks a planned start, a planned end or a start planned at launch given alone', () => {
    const start = scheduleStripLayout({ plannedStart: '2027-03-08', today: '2027-04-01' }, 'en')!;
    expect(start.bar).toEqual({ span: null, start: expect.any(Number), end: null });
    const end = scheduleStripLayout({ plannedEnd: '2027-06-30', today: '2027-04-01' }, 'en')!;
    expect(end.bar).toEqual({ span: null, start: null, end: expect.any(Number) });
    const launch = scheduleStripLayout({ baselineStart: '2027-03-01', today: '2027-04-01' }, 'en')!;
    expect(launch.baseline).toEqual({ span: null, start: expect.any(Number), end: null });
  });

  it('draws a one-day project one day wide, and inverted dates as two marks', () => {
    const oneDay = scheduleStripLayout({ plannedStart: '2027-03-08', plannedEnd: '2027-03-08', today: '2027-04-01' }, 'en')!;
    expect(oneDay.bar.span!.width).toBeGreaterThan(0);
    const inverted = scheduleStripLayout({ plannedStart: '2027-06-30', plannedEnd: '2027-03-08', today: '2027-04-01' }, 'en')!;
    expect(inverted.bar.span).toBeNull();
    expect(inverted.bar.start).toBeGreaterThan(inverted.bar.end!);
  });

  it('has no strip without any date', () => {
    expect(scheduleStripLayout({ today: '2027-04-01' }, 'en')).toBeNull();
  });

  it('spaces the month labels by the measured width, so they never meet', () => {
    // 40 months on the 695px a 1280px screen leaves beside the properties panel.
    const forty = scheduleStripLayout({ plannedStart: '2024-03-01', plannedEnd: '2027-06-30', today: '2026-12-12' }, 'fr', 695)!;
    expect(Math.min(...labelGaps(forty, 695))).toBeGreaterThanOrEqual(66);
    // The same dates on a wide strip get more labels.
    const wide = scheduleStripLayout({ plannedStart: '2024-03-01', plannedEnd: '2027-06-30', today: '2026-12-12' }, 'fr', 1135)!;
    expect(wide.months.length).toBeGreaterThan(forty.months.length);
    // A deadline typed two centuries off keeps a bounded number of labels.
    const far = scheduleStripLayout({ plannedStart: '2027-01-01', deadline: '2207-01-01', today: '2026-12-12' }, 'en', 855)!;
    expect(far.months.length).toBeLessThanOrEqual(Math.floor(855 / 66));
    expect(Math.min(...labelGaps(far, 855))).toBeGreaterThanOrEqual(66);
    // No label runs past the right edge.
    for (const month of forty.months) expect((month.left / 100) * 695).toBeLessThanOrEqual(695 - 34);
  });

  it('labels whole years once a month is narrower than a sixth of a label', () => {
    expect(monthStep(70)).toBe(1);
    expect(monthStep(20)).toBe(6);
    expect(monthStep(5)).toBe(24);
  });
});
