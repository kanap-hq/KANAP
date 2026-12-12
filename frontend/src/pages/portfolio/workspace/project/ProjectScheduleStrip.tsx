import React from 'react';
import { Box, Tooltip } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../../../i18n/useLocale';
import { formatShortDate } from '../../../../lib/dateFormat';
import { localTodayYmd } from '../../../../lib/datetime';
import { scheduleStripLayout, type StripRange } from './scheduleStrip';

const K = 'workspace.project.timeline.strip';

/**
 * The project's schedule on one line, in the roadmap board's language: the planned bar, the
 * planned-at-launch line under it, the "Not before" bracket, the deadline diamond, the actual start
 * (a small triangle above the bar) and today (a line across). Each mark names its date in a tooltip,
 * with the mouse or the keyboard. Every date that is set draws a mark.
 *
 * Bands, top to bottom: month labels 0-14, actual start 15-21, bar 24-36, launch line 40-42.
 */
const stripSx: SxProps<Theme> = (theme) => {
  const k = theme.palette.kanap;
  return {
    position: 'relative',
    height: 54,
    overflow: 'hidden',
    fontSize: 11,
    '& .ps-month': {
      position: 'absolute', top: 0, height: '100%', pl: '4px', boxSizing: 'border-box',
      borderLeft: `1px solid ${k.border.soft}`, color: k.text.secondary, whiteSpace: 'nowrap', lineHeight: '14px',
    },
    // Each mark is a hit box with its drawing inside, so a thin line is easy to point at.
    '& .ps-mark': {
      position: 'absolute', boxSizing: 'border-box', outline: 'none', zIndex: 1,
      '&:focus-visible': { boxShadow: `0 0 0 2px ${theme.palette.primary.main}`, borderRadius: '2px' },
    },
    '& .ps-bar': { top: 24, height: 12, minWidth: 2, borderRadius: '3px', bgcolor: k.schedule.bar },
    '& .ps-baseline': {
      top: 37, height: 8, minWidth: 2,
      '&::after': { content: '""', position: 'absolute', left: 0, right: 0, top: 3, height: 2, borderRadius: '1px', bgcolor: k.text.tertiary },
    },
    '& .ps-line': {
      width: 9, ml: '-4.5px',
      '&::after': { content: '""', position: 'absolute', left: 3.5, width: 2, top: 0, bottom: 0 },
    },
    // Today crosses the strip under the other marks: a mark on the same day leaves it visible.
    '& .ps-today': { top: 14, bottom: 0, zIndex: 0, '&::after': { bgcolor: k.text.tertiary } },
    // A planned date or a date planned at launch without its pair: a tick on its own band.
    '& .ps-planned-point': { top: 24, height: 12, '&::after': { bgcolor: k.schedule.bar } },
    '& .ps-baseline-point': { top: 37, height: 8, '&::after': { bgcolor: k.text.tertiary } },
    '& .ps-actual': {
      top: 14, width: 10, height: 9, ml: '-5px',
      '&::after': {
        content: '""', position: 'absolute', left: 1, top: 1,
        borderLeft: '4px solid transparent', borderRight: '4px solid transparent', borderTop: `6px solid ${k.text.primary}`,
      },
    },
    // "[": the first day the project may start, opening to the right.
    '& .ps-not-before': {
      top: 20, height: 20, width: 6,
      borderLeft: `2px solid ${k.text.secondary}`, borderTop: `2px solid ${k.text.secondary}`, borderBottom: `2px solid ${k.text.secondary}`,
    },
    '& .ps-deadline': {
      top: 25.5, width: 9, height: 9, ml: '-4.5px', transform: 'rotate(45deg)',
      bgcolor: k.bg.primary, border: `1.5px solid ${k.text.primary}`, zIndex: 2,
    },
  };
};

type Mark = { key: string; className: string; left: number; style: React.CSSProperties; tip: string };

/** The strip's width, followed as the page resizes; 0 until it is measured. */
function useWidth(ref: React.RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    setWidth(node.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => setWidth(entries[0]?.contentRect.width ?? 0));
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

export default function ProjectScheduleStrip({ form }: { form: any }) {
  const { t } = useTranslation(['portfolio']);
  const locale = useLocale();
  const ref = React.useRef<HTMLDivElement | null>(null);
  const width = useWidth(ref);
  const layout = React.useMemo(() => scheduleStripLayout({
    plannedStart: form?.planned_start,
    plannedEnd: form?.planned_end,
    baselineStart: form?.baseline_start_date,
    baselineEnd: form?.baseline_end_date,
    notBefore: form?.not_before,
    deadline: form?.deadline,
    actualStart: form?.actual_start,
    today: localTodayYmd(),
  }, locale, width), [form?.actual_start, form?.baseline_end_date, form?.baseline_start_date, form?.deadline, form?.not_before, form?.planned_end, form?.planned_start, locale, width]);

  if (!layout) return null;

  const date = (value: string | null | undefined) => formatShortDate(value, locale, { year: 'always' });
  const pct = (value: number) => `${value}%`;
  const marks: Mark[] = [];
  const point = (key: string, className: string, left: number | null, tip: string) => {
    if (left != null) marks.push({ key, className, left, style: { left: pct(left) }, tip });
  };
  const range = (
    key: 'planned' | 'baseline',
    value: StripRange,
    startValue: string | null | undefined,
    endValue: string | null | undefined,
  ) => {
    if (value.span) {
      marks.push({
        key,
        className: key === 'planned' ? 'ps-bar' : 'ps-baseline',
        left: value.span.left,
        style: { left: pct(value.span.left), width: pct(value.span.width) },
        tip: t(`${K}.${key}`, { start: date(startValue), end: date(endValue) }),
      });
      return;
    }
    const pointClass = `ps-line ps-${key}-point`;
    point(`${key}-start`, pointClass, value.start, t(`${K}.${key}Start`, { date: date(startValue) }));
    point(`${key}-end`, pointClass, value.end, t(`${K}.${key}End`, { date: date(endValue) }));
  };

  point('today', 'ps-line ps-today', layout.today, t(`${K}.today`, { date: date(localTodayYmd()) }));
  range('baseline', layout.baseline, form?.baseline_start_date, form?.baseline_end_date);
  range('planned', layout.planned, form?.planned_start, form?.planned_end);
  point('not-before', 'ps-not-before', layout.notBefore, t(`${K}.notBefore`, { date: date(form?.not_before) }));
  point('actual-start', 'ps-actual', layout.actualStart, t(`${K}.actualStart`, { date: date(form?.actual_start) }));
  point('deadline', 'ps-deadline', layout.deadline, t(`${K}.deadline`, { date: date(form?.deadline) }));
  // The keyboard goes through the marks from left to right (the layers keep today underneath).
  const ordered = [...marks].sort((a, b) => a.left - b.left);

  return (
    <Box ref={ref} className="kanap-schedule-strip" sx={stripSx}>
      {layout.months.map((month) => (
        <Box key={month.left} component="span" className="ps-month" aria-hidden style={{ left: pct(month.left) }}>
          {month.label}
        </Box>
      ))}
      {ordered.map((mark) => (
        <Tooltip key={mark.key} title={mark.tip}>
          <Box
            component="span"
            role="img"
            tabIndex={0}
            aria-label={mark.tip}
            data-mark={mark.key}
            className={`ps-mark ${mark.className}`}
            style={mark.style}
          />
        </Tooltip>
      ))}
    </Box>
  );
}
