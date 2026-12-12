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
    expect(layout!.planned.span!.left).toBeCloseTo(pct(35), 10);
    expect(layout!.planned.span!.width).toBeCloseTo(pct(115), 10);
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
    expect(layout.baseline.span!.left).toBeCloseTo(pct(28), 10);
    expect(layout.baseline.span!.width).toBeCloseTo(pct(31 + 30 + 31), 10);
    expect(layout.notBefore).toBeCloseTo(pct(28), 10);
    expect(layout.deadline).toBeCloseTo(pct(28 + 31 + 30 + 31 + 30 + 14), 10);
    expect(layout.actualStart).toBeCloseTo(pct(35), 10);
    expect(layout.today).toBeCloseTo(pct(28 + 31), 10);
  });

  it('marks a planned start, a planned end or a start planned at launch given alone', () => {
    const start = scheduleStripLayout({ plannedStart: '2027-03-08', today: '2027-04-01' }, 'en')!;
    expect(start.planned).toEqual({ span: null, start: expect.any(Number), end: null });
    const end = scheduleStripLayout({ plannedEnd: '2027-06-30', today: '2027-04-01' }, 'en')!;
    expect(end.planned).toEqual({ span: null, start: null, end: expect.any(Number) });
    const launch = scheduleStripLayout({ baselineStart: '2027-03-01', today: '2027-04-01' }, 'en')!;
    expect(launch.baseline).toEqual({ span: null, start: expect.any(Number), end: null });
  });

  it('draws a one-day project one day wide, and inverted dates as two marks', () => {
    const oneDay = scheduleStripLayout({ plannedStart: '2027-03-08', plannedEnd: '2027-03-08', today: '2027-04-01' }, 'en')!;
    expect(oneDay.planned.span!.width).toBeGreaterThan(0);
    const inverted = scheduleStripLayout({ plannedStart: '2027-06-30', plannedEnd: '2027-03-08', today: '2027-04-01' }, 'en')!;
    expect(inverted.planned.span).toBeNull();
    expect(inverted.planned.start).toBeGreaterThan(inverted.planned.end!);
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
