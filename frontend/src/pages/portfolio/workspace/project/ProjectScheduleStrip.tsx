import React from 'react';
import { Box, Tooltip } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../../../i18n/useLocale';
import { formatShortDate } from '../../../../lib/dateFormat';
import { localTodayYmd } from '../../../../lib/datetime';
import { scheduleStripLayout } from './scheduleStrip';

const K = 'workspace.project.timeline.strip';

/**
 * The project's schedule on one line, in the roadmap board's language: the planned bar, the
 * planned-at-launch line under it, the "Not before" bracket, the deadline diamond, the actual start
 * and today. Each mark names its date in a tooltip. Nothing is drawn for a date that is not set.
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
    '& .ps-mark': { position: 'absolute', boxSizing: 'border-box' },
    '& .ps-bar': { top: 24, height: 12, borderRadius: '3px', bgcolor: k.schedule.bar },
    '& .ps-baseline': {
      top: 38, height: 8,
      '&::after': { content: '""', position: 'absolute', left: 0, right: 0, top: 3, height: 2, borderRadius: '1px', bgcolor: k.text.tertiary, opacity: 0.7 },
    },
    '& .ps-line': {
      width: 9, ml: '-4.5px',
      '&::after': { content: '""', position: 'absolute', left: 3.5, width: 2, top: 0, bottom: 0 },
    },
    '& .ps-today': { top: 16, bottom: 0, '&::after': { bgcolor: k.text.tertiary, opacity: 0.6 } },
    '& .ps-actual': { top: 20, height: 20, '&::after': { bgcolor: k.text.primary } },
    // "[": the first day the project may start, opening to the right.
    '& .ps-not-before': {
      top: 20, height: 20, width: 6,
      borderLeft: `2px solid ${k.text.secondary}`, borderTop: `2px solid ${k.text.secondary}`, borderBottom: `2px solid ${k.text.secondary}`,
    },
    '& .ps-deadline': {
      top: 25.5, width: 9, height: 9, ml: '-4.5px', transform: 'rotate(45deg)',
      bgcolor: k.bg.primary, border: `1.5px solid ${k.text.primary}`, zIndex: 1,
    },
  };
};

type Mark = { key: string; className: string; style: React.CSSProperties; tip: string };

export default function ProjectScheduleStrip({ form }: { form: any }) {
  const { t } = useTranslation(['portfolio']);
  const locale = useLocale();
  const layout = React.useMemo(() => scheduleStripLayout({
    plannedStart: form?.planned_start,
    plannedEnd: form?.planned_end,
    baselineStart: form?.baseline_start_date,
    baselineEnd: form?.baseline_end_date,
    notBefore: form?.not_before,
    deadline: form?.deadline,
    actualStart: form?.actual_start,
    today: localTodayYmd(),
  }, locale), [form?.actual_start, form?.baseline_end_date, form?.baseline_start_date, form?.deadline, form?.not_before, form?.planned_end, form?.planned_start, locale]);

  if (!layout) return null;

  const date = (value: string | null | undefined) => formatShortDate(value, locale, { year: 'always' });
  const pct = (value: number) => `${value}%`;
  const marks: Mark[] = [];
  if (layout.baseline) {
    marks.push({
      key: 'baseline',
      className: 'ps-baseline',
      style: { left: pct(layout.baseline.left), width: pct(layout.baseline.width) },
      tip: t(`${K}.baseline`, { start: date(form?.baseline_start_date), end: date(form?.baseline_end_date) }),
    });
  }
  if (layout.planned) {
    marks.push({
      key: 'planned',
      className: 'ps-bar',
      style: { left: pct(layout.planned.left), width: pct(layout.planned.width) },
      tip: t(`${K}.planned`, { start: date(form?.planned_start), end: date(form?.planned_end) }),
    });
  }
  if (layout.today != null) {
    marks.push({ key: 'today', className: 'ps-line ps-today', style: { left: pct(layout.today) }, tip: t(`${K}.today`, { date: date(localTodayYmd()) }) });
  }
  if (layout.notBefore != null) {
    marks.push({ key: 'not-before', className: 'ps-not-before', style: { left: pct(layout.notBefore) }, tip: t(`${K}.notBefore`, { date: date(form?.not_before) }) });
  }
  if (layout.actualStart != null) {
    marks.push({ key: 'actual-start', className: 'ps-line ps-actual', style: { left: pct(layout.actualStart) }, tip: t(`${K}.actualStart`, { date: date(form?.actual_start) }) });
  }
  if (layout.deadline != null) {
    marks.push({ key: 'deadline', className: 'ps-deadline', style: { left: pct(layout.deadline) }, tip: t(`${K}.deadline`, { date: date(form?.deadline) }) });
  }

  return (
    <Box className="kanap-schedule-strip" sx={stripSx}>
      {layout.months.map((month) => (
        <Box key={month.left} component="span" className="ps-month" aria-hidden style={{ left: pct(month.left) }}>
          {month.label}
        </Box>
      ))}
      {marks.map((mark) => (
        <Tooltip key={mark.key} title={mark.tip}>
          <Box
            component="span"
            role="img"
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
