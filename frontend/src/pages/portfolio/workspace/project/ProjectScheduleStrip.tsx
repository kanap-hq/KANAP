import React from 'react';
import { Box, Tooltip } from '@mui/material';
import { alpha } from '@mui/material/styles';
import type { PopperProps, SxProps, Theme } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../../../i18n/useLocale';
import { formatShortDate } from '../../../../lib/dateFormat';
import { localTodayYmd } from '../../../../lib/datetime';
import { scheduleStripLayout, type StripRange } from './scheduleStrip';

const K = 'workspace.project.timeline.strip';

/** The hatching of the part of a bar after the deadline, as on the portfolio roadmap board. */
const lateBackground = (theme: Theme) => {
  const s = theme.palette.kanap.schedule;
  return `repeating-linear-gradient(135deg, ${alpha(s.late, 0.75)} 0 2px, transparent 2px 6px), ${s.lateFill}`;
};

/**
 * The project's schedule on one line, in the drawings of the portfolio roadmap board: the project's
 * bar (hatched after the deadline), the planned-at-launch line under it, the "Not before" bracket,
 * the deadline diamond (filled once the bar ends after it) and today. Each mark names its dates in a
 * tooltip, with the mouse or the keyboard; a legend under the strip names the marks it draws.
 *
 * Bands, top to bottom: month labels 0-14, bar 24-36, launch line 40-42.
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
    // After the deadline the bar is hatched: its own colour stops where that part starts.
    '& .ps-bar.ps-has-late': {
      bgcolor: 'transparent',
      background: `linear-gradient(to right, ${k.schedule.bar} var(--ps-late-from), transparent var(--ps-late-from))`,
    },
    '& .ps-late': {
      position: 'absolute', top: 0, bottom: 0, right: 0, left: 'var(--ps-late-from)', boxSizing: 'border-box',
      borderRadius: '0 3px 3px 0', background: lateBackground(theme), border: `1px solid ${k.schedule.late}`,
    },
    '& .ps-late-whole .ps-late': { borderRadius: '3px' },
    // The board's line of the dates in force, here the dates planned at launch. Fully opaque: 4.5:1.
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
    // A date of the bar or of the launch line without its pair: a tick on its own band.
    '& .ps-bar-point': { top: 24, height: 12, '&::after': { bgcolor: k.schedule.bar } },
    '& .ps-baseline-point': { top: 37, height: 8, '&::after': { bgcolor: k.text.tertiary } },
    // "[": the first day the project may start, opening to the right.
    '& .ps-not-before': {
      top: 20, height: 20, width: 6,
      borderLeft: `2px solid ${k.text.secondary}`, borderTop: `2px solid ${k.text.secondary}`, borderBottom: `2px solid ${k.text.secondary}`,
    },
    '& .ps-deadline': {
      top: 25.5, width: 9, height: 9, ml: '-4.5px', transform: 'rotate(45deg)',
      bgcolor: k.bg.primary, border: `1.5px solid ${k.text.primary}`, zIndex: 2,
    },
    '& .ps-deadline.ps-missed': { bgcolor: k.schedule.late, borderColor: k.schedule.late },
  };
};

/** The legend: the marks of this strip only, each a small drawing and its name. */
const legendSx: SxProps<Theme> = (theme) => {
  const k = theme.palette.kanap;
  return {
    display: 'flex', flexWrap: 'wrap', columnGap: '16px', rowGap: '4px', mt: '2px',
    fontSize: 11, lineHeight: '16px', color: k.text.tertiary,
    '& .ps-legend-item': { display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' },
    '& .ps-swatch': { display: 'inline-block', flex: 'none', boxSizing: 'border-box' },
    '& .ps-swatch-bar': { width: 14, height: 8, borderRadius: '2px', bgcolor: k.schedule.bar },
    '& .ps-swatch-baseline': { width: 14, height: 2, borderRadius: '1px', bgcolor: k.text.tertiary },
    '& .ps-swatch-not-before': {
      width: 5, height: 12,
      borderLeft: `2px solid ${k.text.secondary}`, borderTop: `2px solid ${k.text.secondary}`, borderBottom: `2px solid ${k.text.secondary}`,
    },
    '& .ps-swatch-deadline': {
      width: 8, height: 8, mx: '1px', transform: 'rotate(45deg)', border: `1.5px solid ${k.text.primary}`, bgcolor: k.bg.primary,
    },
    // The filled diamond, then the hatching that follows it on the strip.
    '& .ps-swatch-missed': { position: 'relative', zIndex: 1, bgcolor: k.schedule.late, borderColor: k.schedule.late },
    '& .ps-swatch-late': { width: 14, height: 8, borderRadius: '0 2px 2px 0', ml: '-4px', background: lateBackground(theme), border: `1px solid ${k.schedule.late}` },
    '& .ps-swatch-today': { width: 2, height: 12, bgcolor: k.text.tertiary },
  };
};

type Mark = {
  key: string;
  className: string;
  left: number;
  style: React.CSSProperties;
  tip: string;
  /** A bar or a line: its tooltip stays under the pointer. */
  long?: boolean;
  /** The bar's part after the deadline, in percent of its width. */
  lateFrom?: number | null;
};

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

/**
 * One mark and its tooltip. A long mark (the bar, the launch line) puts its tooltip under the
 * pointer, where the eye is: anchored to its middle, the tooltip of a bar across the page showed up
 * hundreds of pixels away. MUI's `followCursor` is not used: it keeps the pointer's place in one
 * variable for every tooltip of the page, so a mark reached with the keyboard opened its tooltip at
 * the last place the mouse stood anywhere; here a mark without the pointer keeps its own place.
 */
function StripMark({ mark }: { mark: Mark }) {
  const node = React.useRef<HTMLSpanElement | null>(null);
  const pointerX = React.useRef<number | null>(null);
  const popper = React.useRef<{ update: () => void } | null>(null);
  const anchorEl = React.useMemo<PopperProps['anchorEl']>(() => ({
    getBoundingClientRect: () => {
      const rect = node.current?.getBoundingClientRect() ?? new DOMRect();
      const x = pointerX.current;
      return x == null ? rect : new DOMRect(x, rect.top, 0, rect.height);
    },
  }), []);
  const follow = (event: React.MouseEvent) => {
    pointerX.current = event.clientX;
    popper.current?.update();
  };
  const lateClass = mark.lateFrom != null ? ` ps-has-late${mark.lateFrom === 0 ? ' ps-late-whole' : ''}` : '';
  const style = mark.lateFrom != null
    ? { ...mark.style, '--ps-late-from': `${mark.lateFrom}%` } as React.CSSProperties
    : mark.style;
  return (
    <Tooltip
      title={mark.tip}
      PopperProps={mark.long ? { anchorEl, popperRef: popper as PopperProps['popperRef'] } : undefined}
    >
      <Box
        ref={node}
        component="span"
        role="img"
        tabIndex={0}
        aria-label={mark.tip}
        data-mark={mark.key}
        className={`ps-mark ${mark.className}${lateClass}`}
        style={style}
        onMouseEnter={mark.long ? follow : undefined}
        onMouseMove={mark.long ? follow : undefined}
        onMouseLeave={mark.long ? () => { pointerX.current = null; } : undefined}
      >
        {mark.lateFrom != null && <span className="ps-late" aria-hidden />}
      </Box>
    </Tooltip>
  );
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
    actualEnd: form?.actual_end,
    today: localTodayYmd(),
  }, locale, width), [
    form?.actual_end, form?.actual_start, form?.baseline_end_date, form?.baseline_start_date, form?.deadline,
    form?.not_before, form?.planned_end, form?.planned_start, locale, width,
  ]);

  if (!layout) return null;

  const date = (value: string | null | undefined) => formatShortDate(value, locale, { year: 'always' });
  const pct = (value: number) => `${value}%`;
  // Each date of the bar is named by what it is: "Actual start: 8 Dec 2026 · Planned end: 29 Jan 2027".
  const started = layout.barKind !== 'planned';
  const barStartTip = started
    ? t(`${K}.actualStart`, { date: date(form?.actual_start) })
    : t(`${K}.plannedStart`, { date: date(form?.planned_start) });
  const barEndTip = layout.barKind === 'actual'
    ? t(`${K}.actualEnd`, { date: date(form?.actual_end) })
    : t(`${K}.plannedEnd`, { date: date(form?.planned_end) });
  const baselineStartTip = t(`${K}.baselineStart`, { date: date(form?.baseline_start_date) });
  const baselineEndTip = t(`${K}.baselineEnd`, { date: date(form?.baseline_end_date) });

  const marks: Mark[] = [];
  const point = (key: string, className: string, left: number | null, tip: string) => {
    if (left != null) marks.push({ key, className, left, style: { left: pct(left) }, tip });
  };
  const range = (key: 'bar' | 'baseline', value: StripRange, startTip: string, endTip: string) => {
    if (value.span) {
      marks.push({
        key,
        className: key === 'bar' ? 'ps-bar' : 'ps-baseline',
        left: value.span.left,
        style: { left: pct(value.span.left), width: pct(value.span.width) },
        tip: `${startTip} · ${endTip}`,
        long: true,
        lateFrom: key === 'bar' ? layout.lateFrom : null,
      });
      return;
    }
    const pointClass = `ps-line ps-${key}-point`;
    point(`${key}-start`, pointClass, value.start, startTip);
    point(`${key}-end`, pointClass, value.end, endTip);
  };

  point('today', 'ps-line ps-today', layout.today, t(`${K}.today`, { date: date(localTodayYmd()) }));
  range('baseline', layout.baseline, baselineStartTip, baselineEndTip);
  range('bar', layout.bar, barStartTip, barEndTip);
  point('not-before', 'ps-not-before', layout.notBefore, t(`${K}.notBefore`, { date: date(form?.not_before) }));
  point(
    'deadline',
    `ps-deadline${layout.deadlineMissed ? ' ps-missed' : ''}`,
    layout.deadline,
    t(layout.deadlineMissed ? `${K}.deadlineMissed` : `${K}.deadline`, { date: date(form?.deadline) }),
  );
  // The keyboard goes through the marks from left to right (the layers keep today underneath).
  const ordered = [...marks].sort((a, b) => a.left - b.left);

  const hasBar = !!layout.bar.span || layout.bar.start != null || layout.bar.end != null;
  const hasBaseline = !!layout.baseline.span || layout.baseline.start != null || layout.baseline.end != null;
  const legend: Array<{ key: string; swatch: React.ReactNode }> = [];
  if (hasBar) legend.push({ key: layout.barKind, swatch: <span className="ps-swatch ps-swatch-bar" /> });
  if (hasBaseline) legend.push({ key: 'baseline', swatch: <span className="ps-swatch ps-swatch-baseline" /> });
  if (layout.notBefore != null) legend.push({ key: 'notBefore', swatch: <span className="ps-swatch ps-swatch-not-before" /> });
  if (layout.deadline != null && !layout.deadlineMissed) {
    legend.push({ key: 'deadline', swatch: <span className="ps-swatch ps-swatch-deadline" /> });
  }
  if (layout.deadline != null && layout.deadlineMissed) {
    legend.push({
      key: 'deadlineMissed',
      swatch: (
        <>
          <span className="ps-swatch ps-swatch-deadline ps-swatch-missed" />
          {layout.lateFrom != null && <span className="ps-swatch ps-swatch-late" />}
        </>
      ),
    });
  }
  if (layout.today != null) legend.push({ key: 'today', swatch: <span className="ps-swatch ps-swatch-today" /> });

  return (
    <Box className="kanap-schedule">
      <Box ref={ref} className="kanap-schedule-strip" sx={stripSx}>
        {layout.months.map((month) => (
          <Box key={month.left} component="span" className="ps-month" aria-hidden style={{ left: pct(month.left) }}>
            {month.label}
          </Box>
        ))}
        {ordered.map((mark) => <StripMark key={mark.key} mark={mark} />)}
      </Box>
      <Box className="kanap-schedule-legend" sx={legendSx}>
        {legend.map((item) => (
          <span key={item.key} className="ps-legend-item" data-legend={item.key}>
            <Box component="span" aria-hidden sx={{ display: 'inline-flex', alignItems: 'center' }}>{item.swatch}</Box>
            {t(`${K}.legend.${item.key}`)}
          </span>
        ))}
      </Box>
    </Box>
  );
}
