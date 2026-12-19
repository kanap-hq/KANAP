import React from 'react';
import { Box, Tooltip } from '@mui/material';
import { alpha } from '@mui/material/styles';
import type { PopperProps, SxProps, Theme } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../../../i18n/useLocale';
import { formatShortDate } from '../../../../lib/dateFormat';
import { localTodayYmd } from '../../../../lib/datetime';
import { scheduleStripLayout, type StripPartKind, type StripRange } from './scheduleStrip';
import { useElementWidth } from './timelineColumns';

const K = 'workspace.project.timeline.strip';

/** The hatching of the part of a bar after the deadline, as on the portfolio roadmap board. */
const lateBackground = (theme: Theme) => {
  const s = theme.palette.kanap.schedule;
  return `repeating-linear-gradient(135deg, ${alpha(s.late, 0.75)} 0 2px, transparent 2px 6px), ${s.lateFill}`;
};

/**
 * The project's schedule on one line, in the drawings of the portfolio roadmap board: the project's
 * bar, its lived part dark and its planned part in the board's colour (hatched after the deadline),
 * the planned-at-launch line under it, the "Not before" bracket, the deadline diamond (filled once
 * the bar ends after it) and today. Each mark names its dates in a tooltip, with the mouse, a finger
 * or the keyboard; a legend under the strip names the marks it draws.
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
    // A part of the bar, in its own colour; the first and the last round the bar's ends.
    '& .ps-actual': { '--ps-fill': k.schedule.actual },
    '& .ps-planned': { '--ps-fill': k.schedule.bar },
    '& .ps-bar': { top: 24, height: 12, minWidth: 2, bgcolor: 'var(--ps-fill)' },
    '& .ps-bar.ps-first': { borderTopLeftRadius: 3, borderBottomLeftRadius: 3 },
    '& .ps-bar.ps-last': { borderTopRightRadius: 3, borderBottomRightRadius: 3 },
    // After the deadline the bar is hatched: its own colour stops where that part starts.
    '& .ps-bar.ps-has-late': {
      background: 'linear-gradient(to right, var(--ps-fill) var(--ps-late-from), transparent var(--ps-late-from))',
    },
    '& .ps-late': {
      position: 'absolute', top: 0, bottom: 0, right: 0, left: 'var(--ps-late-from)', boxSizing: 'border-box',
      background: lateBackground(theme), border: `1px solid ${k.schedule.late}`,
    },
    '& .ps-last .ps-late': { borderTopRightRadius: 3, borderBottomRightRadius: 3 },
    '& .ps-first.ps-late-whole .ps-late': { borderTopLeftRadius: 3, borderBottomLeftRadius: 3 },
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
    '& .ps-bar-point': { top: 24, height: 12, '&::after': { bgcolor: 'var(--ps-fill)' } },
    '& .ps-baseline-point': { top: 37, height: 8, '&::after': { bgcolor: k.text.tertiary } },
    // "[": the first day the project may start, opening to the right.
    '& .ps-not-before': {
      top: 20, height: 20, width: 6,
      borderLeft: `2px solid ${k.text.secondary}`, borderTop: `2px solid ${k.text.secondary}`, borderBottom: `2px solid ${k.text.secondary}`,
    },
    // At the end of the deadline's day: a bar ending that day stops at its centre.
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
    '& .ps-swatch-actual': { bgcolor: k.schedule.actual },
    '& .ps-swatch-planned': { bgcolor: k.schedule.bar },
    '& .ps-swatch-bar': { width: 14, height: 8, borderRadius: '2px' },
    // A date alone is drawn as a tick: so is its legend.
    '& .ps-swatch-tick': { width: 2, height: 12 },
    '& .ps-swatch-baseline': { width: 14, height: 2, borderRadius: '1px', bgcolor: k.text.tertiary },
    '& .ps-swatch-baseline-tick': { width: 2, height: 8, bgcolor: k.text.tertiary },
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

/** A tooltip of the strip holds on one line. */
const tipSlotProps = { tooltip: { sx: { whiteSpace: 'nowrap', maxWidth: 'none' } } } as const;

type Mark = {
  key: string;
  className: string;
  left: number;
  style: React.CSSProperties;
  tip: string;
  /** A part of the bar or the launch line: its tooltip goes under the pointer. */
  long?: boolean;
  /** The part after the deadline, in percent of the mark's width. */
  lateFrom?: number | null;
};

/**
 * One mark and its tooltip. A long mark (a part of the bar, the launch line) puts its tooltip under
 * the pointer or the finger, where the eye is: anchored to its middle, the tooltip of a bar across the
 * page showed up hundreds of pixels away. MUI's `followCursor` is not used: it keeps the pointer's
 * place in one variable for every tooltip of the page, so a mark reached with the keyboard opened its
 * tooltip at the last place the mouse stood anywhere. Here a mark the pointer is not on (keyboard
 * focus) anchors its tooltip to itself.
 */
function StripMark({ mark }: { mark: Mark }) {
  const node = React.useRef<HTMLSpanElement | null>(null);
  const lastRect = React.useRef<DOMRect | null>(null);
  const pointerX = React.useRef<number | null>(null);
  const pointerInside = React.useRef(false);
  const popper = React.useRef<{ update: () => void } | null>(null);
  const popperProps = React.useMemo<Partial<PopperProps> | undefined>(() => (mark.long ? {
    anchorEl: {
      getBoundingClientRect: () => {
        // The mark itself while it is on the page; its last place otherwise.
        if (node.current) lastRect.current = node.current.getBoundingClientRect();
        const rect = lastRect.current ?? new DOMRect();
        const x = pointerX.current;
        return x == null ? rect : new DOMRect(x, rect.top, 0, rect.height);
      },
    },
    popperRef: popper as PopperProps['popperRef'],
  } : undefined), [mark.long]);
  const follow = (x: number) => {
    pointerInside.current = true;
    pointerX.current = x;
    popper.current?.update();
  };
  const handlers = mark.long ? {
    onMouseEnter: (event: React.MouseEvent) => follow(event.clientX),
    onMouseMove: (event: React.MouseEvent) => follow(event.clientX),
    onMouseLeave: () => { pointerInside.current = false; pointerX.current = null; },
    onTouchStart: (event: React.TouchEvent) => { if (event.touches[0]) follow(event.touches[0].clientX); },
    onTouchEnd: () => { pointerInside.current = false; },
    // The keyboard reaches the mark without the pointer: its tooltip goes to its middle.
    onFocus: () => { if (!pointerInside.current) pointerX.current = null; },
  } : {};
  const late = mark.lateFrom != null;
  const lateClass = late ? ` ps-has-late${mark.lateFrom === 0 ? ' ps-late-whole' : ''}` : '';
  const style = late ? { ...mark.style, '--ps-late-from': `${mark.lateFrom}%` } as React.CSSProperties : mark.style;
  return (
    <Tooltip title={mark.tip} PopperProps={popperProps} slotProps={tipSlotProps}>
      <Box
        ref={node}
        component="span"
        role="img"
        tabIndex={0}
        aria-label={mark.tip}
        data-mark={mark.key}
        className={`ps-mark ${mark.className}${lateClass}`}
        style={style}
        {...handlers}
      >
        {late && <span className="ps-late" aria-hidden />}
      </Box>
    </Tooltip>
  );
}

export default function ProjectScheduleStrip({ form }: { form: any }) {
  const { t } = useTranslation(['portfolio']);
  const locale = useLocale();
  const [ref, width] = useElementWidth();
  const todayYmd = localTodayYmd();
  const layout = React.useMemo(() => scheduleStripLayout({
    plannedStart: form?.planned_start,
    plannedEnd: form?.planned_end,
    baselineStart: form?.baseline_start_date,
    baselineEnd: form?.baseline_end_date,
    notBefore: form?.not_before,
    deadline: form?.deadline,
    actualStart: form?.actual_start,
    actualEnd: form?.actual_end,
    today: todayYmd,
  }, locale, width), [
    form?.actual_end, form?.actual_start, form?.baseline_end_date, form?.baseline_start_date, form?.deadline,
    form?.not_before, form?.planned_end, form?.planned_start, locale, todayYmd, width,
  ]);

  if (!layout) return null;

  const date = (value: string | null | undefined) => formatShortDate(value, locale, { year: 'always' });
  const pct = (value: number) => `${value}%`;
  // Each date is named by what it is: "Actual start: 8 Dec 2026 · Today: 12 Dec 2026".
  const todayTip = t(`${K}.today`, { date: date(todayYmd) });
  const actualStartTip = t(`${K}.actualStart`, { date: date(form?.actual_start) });
  const actualEndTip = t(`${K}.actualEnd`, { date: date(form?.actual_end) });
  const plannedStartTip = t(`${K}.plannedStart`, { date: date(form?.planned_start) });
  const plannedEndTip = t(`${K}.plannedEnd`, { date: date(form?.planned_end) });
  const partTip: Record<StripPartKind, string> = {
    actual: `${actualStartTip} · ${layout.finished ? actualEndTip : todayTip}`,
    planned: layout.started ? `${todayTip} · ${plannedEndTip}` : `${plannedStartTip} · ${plannedEndTip}`,
  };

  const marks: Mark[] = [];
  const point = (key: string, className: string, left: number | null, tip: string) => {
    if (left != null) marks.push({ key, className, left, style: { left: pct(left) }, tip });
  };
  const { parts } = layout.bar;
  parts.forEach((part, index) => {
    const ends = `${index === 0 ? ' ps-first' : ''}${index === parts.length - 1 ? ' ps-last' : ''}`;
    marks.push({
      key: `bar-${part.kind}`,
      className: `ps-bar ps-${part.kind}${ends}`,
      left: part.span.left,
      style: { left: pct(part.span.left), width: pct(part.span.width) },
      tip: partTip[part.kind],
      long: true,
      lateFrom: part.lateFrom,
    });
  });
  const barStart = layout.bar.start;
  const barEnd = layout.bar.end;
  const endTip = layout.endBasis && {
    planned: plannedEndTip, actual: actualEndTip, today: todayTip, start: actualStartTip,
  }[layout.endBasis];
  if (barStart) {
    point('bar-start', `ps-line ps-bar-point ps-${barStart.kind}`, barStart.left, layout.started ? actualStartTip : plannedStartTip);
  }
  if (barEnd) point('bar-end', `ps-line ps-bar-point ps-${barEnd.kind}`, barEnd.left, layout.finished ? actualEndTip : plannedEndTip);
  // A planned end the running project has left behind keeps its tick.
  point('planned-end', 'ps-line ps-bar-point ps-planned', layout.plannedEnd, plannedEndTip);

  const baselineRange = (value: StripRange) => {
    const startTip = t(`${K}.baselineStart`, { date: date(form?.baseline_start_date) });
    const endTip = t(`${K}.baselineEnd`, { date: date(form?.baseline_end_date) });
    if (value.span) {
      marks.push({
        key: 'baseline',
        className: 'ps-baseline',
        left: value.span.left,
        style: { left: pct(value.span.left), width: pct(value.span.width) },
        tip: `${startTip} · ${endTip}`,
        long: true,
      });
      return;
    }
    point('baseline-start', 'ps-line ps-baseline-point', value.start, startTip);
    point('baseline-end', 'ps-line ps-baseline-point', value.end, endTip);
  };

  point('today', 'ps-line ps-today', layout.today, todayTip);
  baselineRange(layout.baseline);
  point('not-before', 'ps-not-before', layout.notBefore, t(`${K}.notBefore`, { date: date(form?.not_before) }));
  point(
    'deadline',
    `ps-deadline${layout.deadlineMissed ? ' ps-missed' : ''}`,
    layout.deadline,
    [
      t(layout.deadlineMissed ? `${K}.deadlineMissed` : `${K}.deadline`, { date: date(form?.deadline) }),
      endTip,
    ].filter(Boolean).join(' · '),
  );
  // The keyboard goes through the marks from left to right (the layers keep today underneath).
  const ordered = [...marks].sort((a, b) => a.left - b.left);

  // The legend names what is drawn: a part of the bar whose colour shows (a part all hatched shows
  // none), a date alone by its tick.
  const legend: Array<{ key: string; swatch: React.ReactNode }> = [];
  (['actual', 'planned'] as const).forEach((kind) => {
    if (parts.some((part) => part.kind === kind && part.lateFrom !== 0)) {
      legend.push({ key: kind, swatch: <span className={`ps-swatch ps-swatch-bar ps-swatch-${kind}`} /> });
    } else if (
      (parts.length === 0 && (barStart?.kind === kind || barEnd?.kind === kind))
      || (kind === 'planned' && layout.plannedEnd != null)
    ) {
      legend.push({ key: kind, swatch: <span className={`ps-swatch ps-swatch-tick ps-swatch-${kind}`} /> });
    }
  });
  if (layout.baseline.span) {
    legend.push({ key: 'baseline', swatch: <span className="ps-swatch ps-swatch-baseline" /> });
  } else if (layout.baseline.start != null || layout.baseline.end != null) {
    legend.push({ key: 'baseline', swatch: <span className="ps-swatch ps-swatch-baseline-tick" /> });
  }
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
          {parts.some((part) => part.lateFrom != null) && <span className="ps-swatch ps-swatch-late" />}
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
