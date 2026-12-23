import React from 'react';
import { Box, Stack, Typography } from '@mui/material';
import { alpha, useTheme, type Theme } from '@mui/material/styles';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { MONO_FONT_FAMILY } from '../../../../config/ThemeContext';
import { formatDecimal, formatPercentPoints } from '../../../../i18n/formatters';
import { useLocale } from '../../../../i18n/useLocale';
import { buildItemPath } from '../../../../utils/item-ref';
import BoardTip, { type BoardTipHandle } from './BoardTip';
import { BandRow, ProjectRow, type BandRowView, type ProjectRowView, type RowMark } from './BoardRows';
import {
  aggregateColumns,
  buildBand,
  cellFigure,
  cellTint,
  columnsOf,
  dayOfMonth,
  formatDay,
  formatMonth,
  gapOf,
  horizonWeeks,
  indexLoad,
  loadPercent,
  makeAxis,
  monthMarks,
  partRuns,
  projectRuns,
  spanBox,
  toDay,
  WEEK_PX,
  weeksOf,
  xOf,
  type Axis,
  type Column,
  type LoadIndex,
  type Run,
} from './geometry';
import { deadlineMiss, deadlineState } from './facts';
import { joinNames } from './listFormat';
import { projectsWithout } from './panels';
import type { RoadmapProject, RoadmapResponse, RoadmapScale, RoadmapSelection, RoadmapWho } from './types';

/** Width of the frozen column. */
const LEFT_WIDTH = 434;
const HEADER_HEIGHT = 40;
const K = 'planning.board';

export interface RoadmapBoardProps {
  /** The answer of the opening or of "propose". */
  roadmap: RoadmapResponse;
  scale: RoadmapScale;
  selection: RoadmapSelection;
  onSelect: (selection: RoadmapSelection) => void;
  /** The selection comes from the page's address: bring its row into view once, then call `onRevealed`. */
  reveal?: boolean;
  onRevealed?: () => void;
  onMove?: (from: string, to: string) => void;
  onRemove?: (project: RoadmapProject) => void;
}

type Ctx = { axis: Axis; index: LoadIndex; t: TFunction; locale: string; launch: RoadmapResponse['launch']; request?: RoadmapResponse['simulatedRequest'] };

/** First day after the week of `ymd`. */
const weekAfter = (axis: Axis, ymd: string) => axis.origin + (Math.floor((toDay(ymd) - axis.origin) / 7) + 1) * 7;

/** Height of the row band the parts of a project worked each on their own share, from its top. */
const LANES_TOP = 5;
const LANES_HEIGHT = 16;

/**
 * A run in pixels. The parts of a project worked each on their own get a lane each in the row's
 * height, so two parts at the same time are both seen and both reached by the pointer.
 */
function markOf(axis: Axis, run: Run, part: number | null, parts: number): RowMark {
  const from = axis.origin + run.from * 7;
  const to = axis.origin + run.to * 7;
  const box = run.kind === 'work' ? spanBox(axis, from, to, 1, 4) : spanBox(axis, from, to, 0, 2);
  if (part == null || parts < 2) return { kind: run.kind, part, ...box };
  const lane = Math.max(3, Math.floor((LANES_HEIGHT - (parts - 1) * 2) / parts));
  const top = LANES_TOP + part * (lane + 2);
  if (run.kind === 'work') return { kind: run.kind, part, ...box, top, height: lane };
  const thin = Math.max(2, Math.floor(lane / 3));
  return { kind: run.kind, part, ...box, top: top + Math.floor((lane - thin) / 2), height: thin };
}

function deadlineText(p: RoadmapProject, ctx: Ctx): string {
  if (!p.deadline) return '';
  const date = formatDay(toDay(p.deadline), ctx.locale);
  const state = deadlineState(p);
  if (state === 'unscheduled') return ctx.t(`${K}.tip.deadlineUnscheduled`, { date });
  if (state === 'held') return ctx.t(`${K}.tip.deadlineHeld`, { date });
  const miss = deadlineMiss(p);
  return ctx.t(`${K}.tip.${miss.unit === 'days' ? 'deadlineMissedDays' : 'deadlineMissed'}`, { date, count: miss.count });
}

function buildProjectRow(p: RoadmapProject, ctx: Ctx): ProjectRowView {
  const { axis, index, t, locale, launch } = ctx;
  const hidden = !p.id && !p.name;
  const name = p.name ?? t(`${K}.hiddenProject`);
  const gap = gapOf(p);
  const late = launch === 'open' && gap.kind === 'late';
  const independent = p.mode === 'independent' && p.parts.length > 0;
  const lastShown = p.end ?? p.partialEnd ?? p.firstWork ?? p.start;

  const marks = independent
    ? partRuns(p, axis.origin, index).flatMap((runs, part) => runs.map((run) => markOf(axis, run, part, p.parts.length)))
    : projectRuns(p, axis.origin, index).map((run) => markOf(axis, run, null, 1));
  const span = independent && p.start && lastShown ? spanBox(axis, toDay(p.start), weekAfter(axis, lastShown), 1, 4) : null;

  let inForce: ProjectRowView['inForce'] = null;
  if (p.plannedEnd) {
    const from = Math.max(axis.origin, p.plannedStart ? toDay(p.plannedStart) : axis.origin);
    const to = toDay(p.plannedEnd) + 1;
    if (to > from && from < axis.end) inForce = spanBox(axis, from, to, 0, 2);
  }
  const deadline = p.deadline ? { left: xOf(axis, toDay(p.deadline) + 1), missed: deadlineState(p) !== 'held' } : null;

  const unscheduled = gap.kind === 'unscheduled'
    ? (p.reason ? t(`${K}.unscheduled`, { reason: t(`${K}.reasons.${p.reason.code}`) }) : t(`${K}.gap.unscheduled`))
    : null;
  let note: ProjectRowView['note'] = null;
  if (unscheduled) note = { left: 8, text: unscheduled };
  else if (p.servedFirst) {
    // After the bar, or before it when the end of the track leaves no room: always whole. A bar that
    // leaves room on neither side goes without it: the project's panel says it.
    const text = t(`${K}.tags.servedFirst`);
    const width = text.length * 6.2 + 8;
    const right = Math.max(0, ...marks.map((m) => m.left + m.width), deadline ? deadline.left + 5 : 0);
    const first = marks.length ? Math.min(...marks.map((m) => m.left)) : 0;
    const left = right + 10 + width <= axis.width ? right + 10 : first - 10 - width;
    if (left >= 0) note = { left, text };
  }

  const gapText = gap.kind === 'late' ? t(`${K}.gap.late`, { weeks: gap.weeks })
    : gap.kind === 'early' ? t(`${K}.gap.early`, { weeks: gap.weeks })
      : gap.kind === 'same' ? t(`${K}.gap.same`)
        : gap.kind === 'unknownEnd' ? t(`${K}.gap.unknownEnd`) : '';
  const request = ctx.request?.ref === p.key ? ctx.request : undefined;
  const target = request?.targetDeliveryDate;
  const requestLabel = request ? t(`${K}.request.tag`) : null;
  const tags = [
    ...(p.mode === 'independent' ? [t(`${K}.tags.independent`)] : []),
    // A simulated request has no saved dates by definition, even when it has a calculated end.
    ...(p.noDates && !request ? [t(`${K}.tags.noDates`)] : []),
  ];

  const endPhrase = unscheduled
    ?? (gap.kind === 'unknownEnd' ? t(`${K}.gap.unknownEnd`) : t(`${K}.a11y.ends`, { date: formatDay(toDay(p.end!), locale) }));
  const gapPhrase = gap.kind === 'late' ? t(`${K}.a11y.late`, { count: gap.weeks })
    : gap.kind === 'early' ? t(`${K}.a11y.early`, { count: gap.weeks })
      : gap.kind === 'same' ? t(`${K}.a11y.same`, { label: t(`${K}.a11y.endInForce`) }) : '';
  const label = [
    hidden ? name : `${p.ref ?? ''} ${name}`.trim(),
    t(`${K}.a11y.rank`, { rank: p.rank }),
    p.score == null ? '' : t(`${K}.a11y.score`, { score: formatDecimal(p.score, locale, 0) }),
    endPhrase,
    gapPhrase,
    requestLabel,
    ...tags,
    p.servedFirst ? t(`${K}.tags.servedFirst`) : '',
    deadlineText(p, ctx),
    target ? t(`${K}.request.target`, { date: formatDay(toDay(target), locale) }) : '',
  ].filter(Boolean).join(', ');

  return {
    key: p.key,
    rank: p.rank,
    ref: hidden ? null : p.ref,
    href: !hidden && p.ref ? buildItemPath(request ? 'request' : 'project', p.ref) : null,
    name,
    hidden,
    requestLabel,
    tags,
    score: p.score == null ? '' : formatDecimal(p.score, locale, 0),
    gapText,
    gapAlert: late || gap.kind === 'unknownEnd',
    late,
    servedFirst: p.servedFirst,
    span,
    marks,
    inForce,
    deadline,
    target: target && toDay(target) >= axis.origin && toDay(target) < axis.end ? xOf(axis, toDay(target) + 1) : null,
    note,
    label,
  };
}

interface BandModel {
  teams: Array<{ team: BandRowView; members: BandRowView[] }>;
  /** Load and capacity per column, by row key: what a cell's tooltip says. */
  figures: Map<string, Array<{ load: number; capacity: number; percent: number | null }>>;
}

function buildBandModel(roadmap: RoadmapResponse, index: LoadIndex, axis: Axis, columns: Column[], ink: string, t: TFunction, locale: string): BandModel {
  const figures: BandModel['figures'] = new Map();
  const view = (row: ReturnType<typeof buildBand>[number]['team'], foldable: boolean): BandRowView => {
    const values = aggregateColumns(axis, columns, row.perWeek, row.daysPerWeek)
      .map((value) => ({ ...value, percent: loadPercent(value.load, value.capacity) }));
    figures.set(row.key, values);
    const cells = values.flatMap((value, col) => {
      const tint = cellTint(value.percent);
      if (tint == null) return [];
      const figure = cellFigure(value.percent);
      const column = columns[col];
      return [{ col, left: column.left + 1, width: column.width - 2, background: `linear-gradient(${alpha(ink, tint)}, ${alpha(ink, tint)})`, figure: figure == null ? null : String(figure) }];
    });
    const name = row.name || (row.kind === 'team' ? t(`${K}.noTeam`) : '');
    const days = formatDecimal(row.daysPerWeek, locale, 1);
    const tag = row.kind === 'team' ? t(`${K}.persons`, { count: row.persons }) : null;
    return {
      key: row.key,
      kind: row.kind,
      foldable,
      name,
      tag,
      capacityText: t(`${K}.daysPerWeek`, { days }),
      cells,
      label: [name, tag, t(`${K}.a11y.capacity`, { days })].filter(Boolean).join(', '),
    };
  };
  const teams = buildBand(roadmap, index).map(({ team, members }) => ({
    team: view(team, members.length > 0),
    members: members.map((member) => view(member, false)),
  }));
  return { teams, figures };
}

function boardSx(theme: Theme) {
  const k = theme.palette.kanap;
  const opaque = (tint: string) => ({ backgroundColor: k.bg.primary, backgroundImage: `linear-gradient(${tint}, ${tint})` });
  return {
    position: 'relative',
    border: `1px solid ${k.border.default}`,
    borderRadius: '8px',
    bgcolor: k.bg.primary,
    overflow: 'hidden',
    fontSize: 13,
    color: k.text.primary,
    '& .rb-zone': { position: 'relative', overflowY: 'auto', outline: 'none' },
    '& .rb-inner': { position: 'relative', width: 'max-content', minWidth: '100%' },
    '& .rb-grid': { position: 'absolute', top: 0, bottom: 0, pointerEvents: 'none' },
    '& .rb-line': { position: 'absolute', top: 0, bottom: 0, width: '1px', bgcolor: k.border.soft },
    '& .rb-today': { position: 'absolute', top: 0, bottom: 0, width: '2px', bgcolor: k.text.tertiary, opacity: 0.6 },
    '& .rb-head, & .rb-row': { display: 'flex', boxSizing: 'border-box' },
    '& .rb-head': {
      position: 'sticky', top: 0, zIndex: 3, height: HEADER_HEIGHT,
      bgcolor: k.bg.primary, borderBottom: `1px solid ${k.border.default}`,
      fontSize: 11, fontWeight: 500, color: k.text.secondary,
    },
    '& .rb-head .rb-left': { zIndex: 4 },
    '& .rb-row': { position: 'relative', height: 28, borderBottom: `1px solid ${k.border.soft}`, cursor: 'pointer', outline: 'none' },
    // The focus ring goes round the whole row: over the frozen column, under the sticky header.
    '& .rb-row:focus-visible::after': {
      content: '""', position: 'absolute', inset: 0, zIndex: 2, pointerEvents: 'none',
      border: `2px solid ${theme.palette.primary.main}`,
    },
    '& .rb-row[draggable=true]': { cursor: 'grab', userSelect: 'none' },
    '& .rb-row[draggable=true] .rb-rank': { display: 'flex', justifyContent: 'flex-end', alignItems: 'center' },
    '& .rb-row.rb-drop .rb-left': { boxShadow: `inset 0 2px 0 ${theme.palette.primary.main}` },
    '& .rb-row.rb-drop-after .rb-left': { boxShadow: `inset 0 -2px 0 ${theme.palette.primary.main}` },
    '& .rb-person': { height: 24 },
    '& .rb-left': {
      position: 'sticky', left: 0, zIndex: 2, width: LEFT_WIDTH, flex: 'none', boxSizing: 'border-box',
      display: 'flex', alignItems: 'center', gap: '8px', px: '10px',
      bgcolor: k.bg.primary, borderRight: `1px solid ${k.border.default}`,
    },
    '& .rb-row:hover .rb-left': opaque(k.bg.hover),
    '& .rb-row[aria-selected="true"] .rb-left': opaque(k.pill.bg),
    // A project the selected person does not work on: faded, its frozen cell still opaque.
    '& .rb-dim .rb-left > *, & .rb-dim .rb-time': { opacity: 0.32 },
    '& .rb-row:focus-visible .rb-left': { boxShadow: `inset 2px 0 0 ${theme.palette.primary.main}` },
    '& .rb-time': { position: 'relative', flex: 'none' },
    '& .rb-rank': { width: 26, flex: 'none', textAlign: 'right', fontSize: 12, color: k.text.tertiary, fontVariantNumeric: 'tabular-nums' },
    '& .rb-ref': { width: 60, flex: 'none', fontFamily: MONO_FONT_FAMILY, fontSize: 12, color: k.text.tertiary, whiteSpace: 'nowrap' },
    '& .rb-ref a': { color: 'inherit', textDecoration: 'none' },
    '& .rb-ref a:hover': { textDecoration: 'underline' },
    '& .rb-request .rb-ref a': {
      color: k.text.secondary, outline: `1px dashed ${k.text.tertiary}`, outlineOffset: '3px', borderRadius: '2px',
    },
    '& .rb-request .rb-name': { fontWeight: 500 },
    // The name gives way to its tags ("each on their own", "8 persons"), which are never cut.
    '& .rb-namecell': { flex: 1, minWidth: 0, display: 'flex', alignItems: 'baseline' },
    '& .rb-name': { flex: '0 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
    '& .rb-muted': { color: k.text.tertiary },
    '& .rb-tag': { flex: 'none', whiteSpace: 'nowrap', fontSize: 11, color: k.text.tertiary, ml: '6px' },
    // Three digits wide; its header, longer, runs to the left over the empty header of the name.
    '& .rb-score': {
      width: 24, flex: 'none', display: 'flex', justifyContent: 'flex-end', whiteSpace: 'nowrap',
      fontSize: 12, color: k.text.secondary, fontVariantNumeric: 'tabular-nums',
    },
    '& .rb-end': { width: 80, flex: 'none', textAlign: 'right', fontSize: 12, color: k.text.secondary, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
    '& .rb-alert': { color: k.roadmap.late },
    '& .rb-chev': { width: 14, flex: 'none', display: 'inline-flex', color: k.text.tertiary, '& svg': { fontSize: 14 } },
    '& .rb-team .rb-name': { fontWeight: 500 },
    '& .rb-person .rb-namecell': { pl: '14px' },
    '& .rb-person .rb-name': { color: k.text.secondary },
    '& .rb-month': {
      position: 'absolute', top: 4, pl: '4px', boxSizing: 'border-box', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
      fontSize: 11, color: k.text.secondary,
    },
    '& .rb-day': { position: 'absolute', bottom: 4, textAlign: 'center', fontSize: 11, fontWeight: 400, color: k.text.tertiary, fontVariantNumeric: 'tabular-nums' },
    '& .rb-bar': { position: 'absolute', top: 8, height: 12, borderRadius: '3px', bgcolor: k.roadmap.bar, boxSizing: 'border-box' },
    '& .rb-first': { bgcolor: k.text.secondary },
    '& .rb-late': {
      background: `repeating-linear-gradient(135deg, ${alpha(k.roadmap.late, 0.75)} 0 2px, transparent 2px 6px), ${k.roadmap.lateFill}`,
      border: `1px solid ${k.roadmap.late}`,
    },
    '& .rb-wait': { position: 'absolute', top: 12, height: 4, borderRadius: '2px', bgcolor: k.roadmap.wait },
    '& .rb-span': { position: 'absolute', top: 11, height: 6, borderRadius: '3px', bgcolor: alpha(k.roadmap.bar, 0.28) },
    '& .rb-inforce': { position: 'absolute', top: 22, height: 2, borderRadius: '1px', bgcolor: k.text.tertiary, opacity: 0.7 },
    '& .rb-target': { position: 'absolute', top: 4, height: 20, width: 7, borderLeft: `2px dashed ${k.text.primary}` },
    '& .rb-diamond': {
      position: 'absolute', top: 9, width: 9, height: 9, ml: '-5px', transform: 'rotate(45deg)', boxSizing: 'border-box',
      bgcolor: k.bg.primary, border: `1.5px solid ${k.text.primary}`, zIndex: 1,
    },
    '& .rb-missed': { bgcolor: k.roadmap.late, borderColor: k.roadmap.late },
    '& .rb-note': { position: 'absolute', top: 6, fontSize: 11, lineHeight: '16px', color: k.text.tertiary, whiteSpace: 'nowrap' },
    '& .rb-cell': {
      position: 'absolute', top: 3, bottom: 3, borderRadius: '3px', display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 11, color: k.text.secondary, fontVariantNumeric: 'tabular-nums',
      // The ink is laid over the opaque surface: the "today" line passes under a cell, not over its figure.
      backgroundColor: k.bg.primary,
    },
    '& .rb-focus': { position: 'absolute', top: 2, bottom: 2, borderRadius: '3px', boxShadow: `inset 0 0 0 2px ${theme.palette.primary.main}`, pointerEvents: 'none' },
    '& .rb-section': {
      px: '10px', py: '6px', fontSize: 12, fontWeight: 500, color: k.text.tertiary,
      borderTop: `1px solid ${k.border.default}`, borderBottom: `1px solid ${k.border.soft}`,
    },
  } as const;
}

/** The grid of the weeks or months and the "today" line, one layer behind the rows of a zone. */
const GridLayer = React.memo(function GridLayer({ axis, columns, today }: { axis: Axis; columns: Column[]; today: number }) {
  const style: React.CSSProperties = { left: LEFT_WIDTH, width: axis.width };
  if (axis.scale === 'week') {
    style.backgroundImage = 'linear-gradient(to right, var(--rb-grid) 1px, transparent 1px)';
    style.backgroundSize = `${WEEK_PX}px 100%`;
  }
  return (
    <div className="rb-grid" style={style} aria-hidden>
      {axis.scale === 'month' && columns.map((column) => <span key={column.start} className="rb-line" style={{ left: column.left }} />)}
      <span className="rb-today" style={{ left: today }} />
    </div>
  );
});

const BoardHeader = React.memo(function BoardHeader({ axis, columns, locale, t, width }: { axis: Axis; columns: Column[]; locale: string; t: TFunction; width: number }) {
  const marks = React.useMemo(() => monthMarks(axis, columns, locale), [axis, columns, locale]);
  return (
    <div className="rb-head" aria-hidden>
      <div className="rb-left">
        <span className="rb-rank">{t(`${K}.columns.rank`)}</span>
        <span className="rb-ref" />
        <span className="rb-namecell"><span className="rb-name">{t(`${K}.columns.project`)}</span></span>
        <span className="rb-score">{t(`${K}.columns.score`)}</span>
        <span className="rb-end">{t(`${K}.columns.gap`)}</span>
      </div>
      <div className="rb-time" style={{ width }}>
        {marks.map((mark) => <span key={mark.left} className="rb-month" style={{ left: mark.left, maxWidth: mark.width }}>{mark.label}</span>)}
        {axis.scale === 'week' && columns.map((column) => (
          <span key={column.start} className="rb-day" style={{ left: column.left, width: column.width }}>{dayOfMonth(column.start)}</span>
        ))}
      </div>
    </div>
  );
});

function Legend({ t, exploring }: { t: TFunction; exploring: boolean }) {
  const items: Array<{ key: string; sx: (theme: Theme) => object }> = [
    { key: 'work', sx: (th) => ({ width: 14, height: 8, borderRadius: '2px', bgcolor: th.palette.kanap.roadmap.bar }) },
    { key: 'wait', sx: (th) => ({ width: 14, height: 4, borderRadius: '2px', bgcolor: th.palette.kanap.roadmap.wait }) },
    {
      key: 'late',
      sx: (th) => ({
        width: 14, height: 8, borderRadius: '2px', boxSizing: 'border-box', border: `1px solid ${th.palette.kanap.roadmap.late}`,
        background: `repeating-linear-gradient(135deg, ${alpha(th.palette.kanap.roadmap.late, 0.75)} 0 2px, transparent 2px 6px), ${th.palette.kanap.roadmap.lateFill}`,
      }),
    },
    { key: 'servedFirst', sx: (th) => ({ width: 14, height: 8, borderRadius: '2px', bgcolor: th.palette.kanap.text.secondary }) },
    { key: 'independent', sx: (th) => ({ width: 14, height: 6, borderRadius: '2px', bgcolor: alpha(th.palette.kanap.roadmap.bar, 0.28) }) },
    { key: 'inForce', sx: (th) => ({ width: 14, height: 2, bgcolor: th.palette.kanap.text.tertiary, opacity: 0.7 }) },
    { key: 'deadlineHeld', sx: (th) => ({ width: 8, height: 8, transform: 'rotate(45deg)', boxSizing: 'border-box', border: `1.5px solid ${th.palette.kanap.text.primary}` }) },
    { key: 'deadlineMissed', sx: (th) => ({ width: 8, height: 8, transform: 'rotate(45deg)', bgcolor: th.palette.kanap.roadmap.late }) },
    { key: 'today', sx: (th) => ({ width: 2, height: 12, bgcolor: th.palette.kanap.text.tertiary, opacity: 0.6 }) },
    { key: 'load', sx: (th) => ({ width: 10, height: 10, borderRadius: '2px', bgcolor: alpha(th.palette.kanap.roadmap.loadInk, 0.15) }) },
  ];
  return (
    <Stack direction="row" flexWrap="wrap" sx={{ columnGap: 2, rowGap: 0.5 }}>
      {items.filter((item) => !exploring || item.key !== 'late').map((item) => (
        <Stack key={item.key} direction="row" alignItems="center" spacing={0.75}>
          <Box aria-hidden sx={item.sx} />
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{t(`${K}.legend.${item.key}`)}</Typography>
        </Stack>
      ))}
    </Stack>
  );
}

function rowOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? (target.closest('[data-row]') as HTMLElement | null) : null;
}

function rowElement(zone: HTMLElement | null, key: string): HTMLElement | null {
  return zone?.querySelector<HTMLElement>(`[data-row="${key}"]`) ?? null;
}

/** Brings a row into the zone's height, under its sticky header, without moving across. */
function revealRow(zone: HTMLElement, row: HTMLElement, top: number) {
  if (row.offsetTop < zone.scrollTop + top) zone.scrollTop = row.offsetTop - top;
  else if (row.offsetTop + row.offsetHeight > zone.scrollTop + zone.clientHeight) zone.scrollTop = row.offsetTop + row.offsetHeight - zone.clientHeight;
}

function isFocusVisible(element: Element): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    return true;
  }
}

/**
 * The portfolio roadmap: the projects in rank order on a time axis, and under them, on the same
 * weeks, the load of each team and person. A function of the answer it is given: no request.
 */
export default function RoadmapBoard({ roadmap, scale, selection, onSelect, onMove, onRemove, reveal = false, onRevealed }: RoadmapBoardProps) {
  const { t } = useTranslation('portfolio');
  const locale = useLocale();
  const theme = useTheme();
  const ink = theme.palette.kanap.roadmap.loadInk;

  const projectZone = React.useRef<HTMLDivElement>(null);
  // Width of the timeline the month view fills: measured, kept while it moves by less than a pixel.
  const [timelineWidth, setTimelineWidth] = React.useState(0);
  React.useLayoutEffect(() => {
    const measure = () => {
      const zone = projectZone.current;
      if (!zone) return;
      const next = Math.floor(zone.clientWidth - LEFT_WIDTH);
      setTimelineWidth((prev) => (Math.abs(prev - next) > 1 ? next : prev));
    };
    measure();
    // The page's properties panel opening or resized changes the board's width, not the window's.
    const zone = projectZone.current;
    const observer = typeof ResizeObserver === 'undefined' || !zone ? null : new ResizeObserver(measure);
    if (zone) observer?.observe(zone);
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [roadmap.projects.length]);
  const fillWidth = scale === 'month' ? timelineWidth : 0;
  const axis = React.useMemo(() => makeAxis(roadmap.weekZero, horizonWeeks(roadmap), scale, fillWidth), [roadmap, scale, fillWidth]);
  const columns = React.useMemo(() => columnsOf(axis), [axis]);
  const index = React.useMemo(() => indexLoad(roadmap.weeks, roadmap.capacity), [roadmap]);
  const today = xOf(axis, toDay(roadmap.today));

  const projectRows = React.useMemo(
    () => roadmap.projects.map((p) => buildProjectRow(p, { axis, index, t, locale, launch: roadmap.launch, request: roadmap.simulatedRequest })),
    [roadmap, axis, index, t, locale],
  );
  const band = React.useMemo(() => buildBandModel(roadmap, index, axis, columns, ink, t, locale), [roadmap, index, axis, columns, ink, t, locale]);

  const [openTeams, setOpenTeams] = React.useState<Set<string> | null>(null);
  const open = React.useMemo(() => {
    if (openTeams) return openTeams;
    const first = band.teams.find((team) => team.team.foldable);
    return new Set(first ? [first.team.key] : []);
  }, [openTeams, band]);
  const bandRows = React.useMemo(
    () => band.teams.flatMap(({ team, members }) => [team, ...(open.has(team.key) ? members : [])]),
    [band, open],
  );

  const selectedProject = selection?.kind === 'project' ? selection.key : null;
  const dimmed = React.useMemo(() => (selection?.kind === 'person' ? projectsWithout(roadmap, selection.key) : null), [roadmap, selection]);
  /** Band rows of persons are keyed `p:<person id>`; a selected person is named by her id. */
  const selectedPerson = selection?.kind === 'person' ? `p:${selection.key}` : null;
  const [activeProject, setActiveProject] = React.useState<string | null>(null);
  const [activeBand, setActiveBand] = React.useState<string | null>(null);
  const [activeCol, setActiveCol] = React.useState<number | null>(null);
  const tabbableProject = [activeProject, selectedProject].find((key) => key && projectRows.some((row) => row.key === key)) ?? projectRows[0]?.key;
  const tabbableBand = [activeBand, selectedPerson].find((key) => key && bandRows.some((row) => row.key === key)) ?? bandRows[0]?.key;

  const bandZone = React.useRef<HTMLDivElement>(null);
  const tip = React.useRef<BoardTipHandle>(null);
  const tipAnchor = React.useRef<Element | null>(null);

  const projectByKey = React.useMemo(() => new Map(roadmap.projects.map((p) => [p.key, p])), [roadmap]);
  const whoName = React.useCallback((who: RoadmapWho) => {
    if (who.personId) {
      const person = roadmap.persons.find((candidate) => candidate.id === who.personId);
      return person ? [person.firstName, person.lastName].filter(Boolean).join(' ') : '';
    }
    const team = roadmap.teams.find((candidate) => candidate.id === who.teamId);
    return team?.name ?? t(`${K}.noTeam`);
  }, [roadmap, t]);

  /** What the tooltip of a bar, a diamond or a cell says; read when it opens, never in advance. */
  const describe = (kind: string, rowKey: string, extra: number | null): string => {
    const day = (ymd: string) => formatDay(toDay(ymd), locale);
    if (kind === 'cell') {
      const value = extra == null ? undefined : band.figures.get(rowKey)?.[extra];
      if (!value || extra == null) return '';
      const start = columns[extra].start;
      const period = scale === 'week' ? t(`${K}.tip.weekOf`, { date: formatDay(start, locale) }) : formatMonth(start, locale);
      return t(`${K}.tip.cell`, {
        period,
        load: formatDecimal(value.load, locale, 1),
        capacity: formatDecimal(value.capacity, locale, 1),
        percent: formatPercentPoints(value.percent ?? 0, locale, 0),
      });
    }
    const p = projectByKey.get(rowKey);
    if (!p) return '';
    if (kind === 'target' && roadmap.simulatedRequest?.targetDeliveryDate) {
      return t(`${K}.request.target`, { date: formatDay(toDay(roadmap.simulatedRequest.targetDeliveryDate), locale) });
    }
    if (kind === 'deadline') {
      const tip = deadlineText(p, { axis, index, t, locale, launch: roadmap.launch });
      return p.end ? `${tip} · ${t(`${K}.panel.fields.end`)} ${formatDay(toDay(p.end), locale)}` : tip;
    }
    const part = extra == null ? null : p.parts[extra];
    const dates = part ?? p;
    const end = part ? part.end : p.end;
    const lines: string[] = [];
    if (dates.firstWork) {
      if (part && end) lines.push(t(`${K}.tip.part`, { who: joinNames(part.who.map(whoName), locale), from: day(dates.firstWork), to: day(end) }));
      else lines.push(end ? t(`${K}.tip.work`, { from: day(dates.firstWork), to: day(end) }) : t(`${K}.tip.workUnknownEnd`, { from: day(dates.firstWork) }));
    }
    // The tooltip says what the bar draws, counted the same way: weeks without work between the
    // start and the first week of work (waiting), and after it (paused). The server's `waitWeeks`
    // (weeks before the start, with no place yet) is not drawn, so it is not said here either.
    const runs = part ? partRuns(p, axis.origin, index)[extra!] : projectRuns(p, axis.origin, index);
    const waited = weeksOf(runs, 'wait');
    if (waited > 0) lines.push(t(`${K}.tip.waiting`, { count: waited }));
    const paused = weeksOf(runs, 'pause');
    if (paused > 0) lines.push(t(`${K}.tip.paused`, { count: paused }));
    if (p.plannedStart && p.plannedEnd) lines.push(t(`${K}.tip.inForce`, { from: day(p.plannedStart), to: day(p.plannedEnd) }));
    return lines.join('\n');
  };
  const describeRef = React.useRef(describe);
  describeRef.current = describe;

  const showTip = (element: HTMLElement, immediate: boolean, announce = false) => {
    const row = rowOf(element);
    const kind = element.dataset.tip;
    if (!row) return;
    const extraRaw = kind === 'cell' ? element.dataset.col : element.dataset.part;
    const text = element.dataset.tipText ?? (kind
      ? describeRef.current(kind, row.dataset.row!, extraRaw == null || extraRaw === '' ? null : Number(extraRaw))
      : '');
    tipAnchor.current = element;
    if (text) tip.current?.show(element, text, { immediate, announce });
    else tip.current?.hide();
  };
  const hideTip = () => {
    tipAnchor.current = null;
    tip.current?.hide();
  };
  const onPointerOver = (event: React.MouseEvent) => {
    const target = event.target instanceof Element ? (event.target.closest('[data-tip], [data-tip-text]') as HTMLElement | null) : null;
    if (target === tipAnchor.current) return;
    if (target) showTip(target, false);
    else hideTip();
  };

  const toggle = (kind: 'project' | 'person', key: string) => {
    onSelect(selection?.kind === kind && selection.key === key ? null : { kind, key });
  };
  const toggleTeam = (key: string) => {
    setOpenTeams(() => {
      const next = new Set(open);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  // A selection made by the page's address: unfold the person's team, then bring the row into
  // view, once. A click never scrolls the page, and the team can be folded again.
  React.useEffect(() => {
    if (!reveal || (selection?.kind !== 'project' && selection?.kind !== 'person')) return;
    const zone = selection.kind === 'project' ? projectZone.current : bandZone.current;
    const key = selection.kind === 'project' ? selection.key : `p:${selection.key}`;
    const row = rowElement(zone, key);
    if (!row) {
      const team = band.teams.find((candidate) => candidate.members.some((member) => member.key === key));
      if (team && !open.has(team.team.key)) setOpenTeams(new Set([...open, team.team.key]));
      return;
    }
    if (zone) revealRow(zone, row, selection.kind === 'project' ? HEADER_HEIGHT : 0);
    zone?.scrollIntoView?.({ block: 'nearest' });
    onRevealed?.();
  }, [reveal, selection, bandRows.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const activateBandRow = (key: string) => {
    const row = bandRows.find((candidate) => candidate.key === key);
    if (!row) return;
    if (row.kind === 'team') {
      if (row.foldable) toggleTeam(key);
    } else toggle('person', key.slice(2));
  };

  const moveTo = (zone: HTMLDivElement | null, keys: string[], from: number, key: string, top: number): string | null => {
    let next = from;
    if (key === 'ArrowDown') next = from + 1;
    else if (key === 'ArrowUp') next = from - 1;
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = keys.length - 1;
    else return null;
    next = Math.min(Math.max(next, 0), keys.length - 1);
    const element = rowElement(zone, keys[next]);
    if (zone && element) {
      element.focus({ preventScroll: true });
      revealRow(zone, element, top);
    }
    return keys[next];
  };

  /** Tab leaves the projects for the band, Shift+Tab comes back: one stop per zone, in reading order. */
  const tabTo = (event: React.KeyboardEvent, zone: HTMLDivElement | null, key: string | undefined) => {
    const element = key ? rowElement(zone, key) : null;
    if (!element) return false;
    event.preventDefault();
    hideTip();
    element.focus({ preventScroll: true });
    return true;
  };

  const exploring = roadmap.launch === 'propose';
  const movable = exploring && onMove ? roadmap.projects.filter((p) => p.id) : [];
  const removeHint = exploring && onRemove ? t(`${K}.explore.remove`) : undefined;
  const [dragging, setDragging] = React.useState<string | null>(null);
  const dragged = dragging ? projectByKey.get(dragging) : null;
  const showTarget = !!dragged?.id && !!removeHint;
  const endDrag = () => {
    setDragging(null);
    projectZone.current?.querySelector('.rb-drop, .rb-drop-after')?.classList.remove('rb-drop', 'rb-drop-after');
  };
  const moved = React.useRef<string | null>(null);
  const move = (from: string, to: string) => {
    const source = projectByKey.get(from)?.id;
    const target = projectByKey.get(to)?.id;
    if (!onMove || !source || !target || source === target) return;
    hideTip();
    setActiveProject(from);
    moved.current = from;
    rowElement(projectZone.current, from)?.focus({ preventScroll: true });
    onMove(source, target);
  };
  React.useLayoutEffect(() => {
    setDragging(null);
    const zone = projectZone.current;
    const row = zone && moved.current && rowElement(zone, moved.current);
    if (zone && row && (row === document.activeElement || document.activeElement === document.body)) {
      row.focus({ preventScroll: true });
      revealRow(zone, row, HEADER_HEIGHT);
    }
    moved.current = null;
  }, [roadmap]);

  const onProjectKey = (event: React.KeyboardEvent) => {
    const row = rowOf(event.target);
    if (!row) return;
    const key = row.dataset.row!;
    if (event.key === 'Tab' && !event.shiftKey && tabTo(event, bandZone.current, tabbableBand)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      toggle('project', key);
      return;
    }
    if (event.key === 'Escape') {
      if (dragging) {
        event.stopPropagation();
        endDrag();
        return;
      }
      if (selection) onSelect(null);
      hideTip();
      return;
    }
    if (roadmap.launch === 'propose' && event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const index = movable.findIndex((p) => p.key === key);
      const target = movable[index + (event.key === 'ArrowUp' ? -1 : 1)];
      if (index >= 0 && target) move(key, target.key);
      return;
    }
    const keys = projectRows.map((item) => item.key);
    const next = moveTo(projectZone.current, keys, keys.indexOf(key), event.key, HEADER_HEIGHT);
    if (next) {
      event.preventDefault();
      setActiveProject(next);
      showRowTip(rowElement(projectZone.current, next));
    }
  };

  const onBandKey = (event: React.KeyboardEvent) => {
    const row = rowOf(event.target);
    if (!row) return;
    const key = row.dataset.row!;
    if (event.key === 'Tab' && event.shiftKey && tabTo(event, projectZone.current, tabbableProject)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      // A fold can take the tooltip's anchor away: close it in the same render.
      hideTip();
      activateBandRow(key);
      return;
    }
    if (event.key === 'Escape') {
      if (selection) onSelect(null);
      setActiveCol(null);
      hideTip();
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const zone = bandZone.current;
      const firstShown = Math.max(0, columns.findIndex((column) => column.left >= (zone?.scrollLeft ?? 0)));
      const current = activeCol ?? firstShown - (event.key === 'ArrowRight' ? 1 : -1);
      setActiveCol(Math.min(Math.max(current + (event.key === 'ArrowRight' ? 1 : -1), 0), columns.length - 1));
      setActiveBand(key);
      return;
    }
    const keys = bandRows.map((item) => item.key);
    const next = moveTo(bandZone.current, keys, keys.indexOf(key), event.key, 0);
    if (next) {
      event.preventDefault();
      // The keyboard's cell moves to another row: the tooltip closes with the old one and the
      // effect below opens it on the new one, so it never points at a cell no longer drawn.
      hideTip();
      setActiveBand(next);
    }
  };

  // The keyboard's column in the band: keep it in view and say what it holds.
  React.useEffect(() => {
    const zone = bandZone.current;
    if (activeCol == null || !zone || !zone.contains(document.activeElement)) return;
    const column = columns[activeCol];
    if (!column) return;
    const span = zone.clientWidth - LEFT_WIDTH;
    if (column.left < zone.scrollLeft) zone.scrollLeft = column.left;
    else if (column.left + column.width > zone.scrollLeft + span) zone.scrollLeft = column.left + column.width - span;
    const marker = rowElement(zone, tabbableBand ?? '')?.querySelector<HTMLElement>('[data-focus-cell]');
    if (!marker || !tabbableBand) return;
    const text = describeRef.current('cell', tabbableBand, activeCol);
    if (text) tip.current?.show(marker, text, { immediate: true, announce: true });
    else tip.current?.hide();
  }, [activeCol, tabbableBand, columns]);

  const showRowTip = (row: HTMLElement | null) => {
    const mark = row?.querySelector<HTMLElement>('[data-tip]');
    if (mark) showTip(mark, true);
    else hideTip();
  };
  // Tab into the zone: the row's tooltip opens as from the arrows (not on a click).
  const onProjectFocus = (event: React.FocusEvent) => {
    const row = rowOf(event.target);
    if (row && row === event.target && isFocusVisible(row)) showRowTip(row);
  };
  const onZoneBlur = (event: React.FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) hideTip();
  };

  const onProjectClick = (event: React.MouseEvent) => {
    if (event.target instanceof Element && event.target.closest('a')) return;
    const row = rowOf(event.target);
    if (!row) return;
    setActiveProject(row.dataset.row!);
    toggle('project', row.dataset.row!);
  };
  const onBandClick = (event: React.MouseEvent) => {
    hideTip();
    const row = rowOf(event.target);
    if (!row) return;
    setActiveBand(row.dataset.row!);
    setActiveCol(null);
    activateBandRow(row.dataset.row!);
  };

  // One horizontal position for both zones; equal within a pixel stops the echo between them.
  const follow = (from: HTMLDivElement | null, to: HTMLDivElement | null) => {
    if (from && to && Math.abs(to.scrollLeft - from.scrollLeft) > 1) to.scrollLeft = from.scrollLeft;
  };
  const hasBand = bandRows.length > 0;
  const onProjectWheel = (event: React.WheelEvent) => {
    const across = event.deltaX || (event.shiftKey ? event.deltaY : 0);
    if (hasBand && across && bandZone.current) bandZone.current.scrollLeft += across;
  };

  const sx = React.useMemo(() => boardSx(theme), [theme]);
  const gridVar = { '--rb-grid': theme.palette.kanap.border.soft } as React.CSSProperties;

  if (roadmap.projects.length === 0) {
    const code = roadmap.onHold.length > 0 && roadmap.missing.excluded.length === 0 ? 'onHold'
      : roadmap.missing.excluded.length > 0 ? 'noEffort' : 'none';
    return (
      <Box>
        <Box sx={(th) => ({ fontSize: 13, color: th.palette.kanap.text.tertiary })}>{t(`${K}.empty.${code}`)}</Box>
      </Box>
    );
  }

  return (
    <Box>
      {/* Keep the legend in flow so even a wrapped legend gives way without shifting the rows. */}
      <Box sx={{ mb: 1, position: showTarget ? 'sticky' : 'static', top: 0, zIndex: 4 }}>
        <div style={{ visibility: showTarget ? 'hidden' : 'visible' }}>
          <Legend t={t} exploring={exploring} />
        </div>
        {showTarget && (
          <Box
            sx={{
              position: 'absolute', inset: 0, minHeight: 28, display: 'flex', alignItems: 'center', justifyContent: 'center',
              bgcolor: 'kanap.bg.primary', color: 'kanap.text.secondary', fontSize: 13, fontWeight: 500,
              border: '1px dashed', borderColor: 'kanap.border.fieldHover', borderRadius: '6px',
              '&.rb-remove-over': { borderStyle: 'solid', borderColor: 'primary.main', bgcolor: 'primary.main', color: 'primary.contrastText' },
            }}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              event.currentTarget.classList.add('rb-remove-over');
            }}
            onDragLeave={(event) => event.currentTarget.classList.remove('rb-remove-over')}
            onDrop={(event) => {
              event.preventDefault();
              endDrag();
              onRemove?.(dragged);
            }}
          >
            {removeHint}
          </Box>
        )}
      </Box>
      <Box sx={sx} style={gridVar}>
        <div
          ref={projectZone}
          className="rb-zone"
          role="listbox"
          aria-label={t(`${K}.projects`)}
          style={{ maxHeight: hasBand ? '58vh' : '80vh', overflowX: hasBand ? 'hidden' : 'auto' }}
          onScroll={() => follow(projectZone.current, bandZone.current)}
          onWheel={onProjectWheel}
          onDragStart={(event) => {
            const row = rowOf(event.target);
            if (!row?.draggable || event.target !== row) return;
            setDragging(row.dataset.row!);
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', row.querySelector('.rb-ref')?.textContent ?? '');
            hideTip();
          }}
          onDragOver={(event) => {
            const row = rowOf(event.target);
            if (!dragged || !row?.draggable) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            const target = projectByKey.get(row.dataset.row!);
            if (target && dragged !== target) {
              row.classList.add(dragged.rank < target.rank ? 'rb-drop-after' : 'rb-drop');
            }
          }}
          onDragLeave={(event) => rowOf(event.target)?.classList.remove('rb-drop', 'rb-drop-after')}
          onDrop={(event) => {
            const row = rowOf(event.target);
            if (!dragged || !row?.draggable) return;
            event.preventDefault();
            endDrag();
            move(dragged.key, row.dataset.row!);
          }}
          onDragEnd={endDrag}
          onKeyDown={onProjectKey}
          onFocus={onProjectFocus}
          onBlur={onZoneBlur}
          onClick={onProjectClick}
          onMouseOver={onPointerOver}
          onMouseLeave={hideTip}
        >
          <div className="rb-inner">
            <GridLayer axis={axis} columns={columns} today={today} />
            <BoardHeader axis={axis} columns={columns} locale={locale} t={t} width={axis.width} />
            {projectRows.map((row) => (
              <ProjectRow
                key={row.key}
                row={row}
                width={axis.width}
                selected={row.key === selectedProject}
                dimmed={dimmed?.has(row.key) ?? false}
                moveHint={movable.length > 1 && projectByKey.get(row.key)?.id ? t(`${K}.explore.move`) : undefined}
                removeHint={projectByKey.get(row.key)?.id ? removeHint : undefined}
                tabbable={row.key === tabbableProject}
              />
            ))}
          </div>
        </div>
        {hasBand && (
          <>
            <div className="rb-section">{t(`${K}.load`)}</div>
            <div
              ref={bandZone}
              className="rb-zone"
              role="listbox"
              aria-label={t(`${K}.load`)}
              style={{ maxHeight: '36vh', overflowX: 'auto' }}
              onScroll={() => follow(bandZone.current, projectZone.current)}
              onKeyDown={onBandKey}
              onBlur={onZoneBlur}
              onClick={onBandClick}
              onMouseOver={onPointerOver}
              onMouseLeave={hideTip}
            >
              <div className="rb-inner">
                <GridLayer axis={axis} columns={columns} today={today} />
                {bandRows.map((row) => (
                  <BandRow
                    key={row.key}
                    row={row}
                    width={axis.width}
                    open={open.has(row.key)}
                    selected={row.key === selectedPerson}
                    tabbable={row.key === tabbableBand}
                    focusBox={row.key === tabbableBand && activeCol != null && columns[activeCol] ? { left: columns[activeCol].left, width: columns[activeCol].width } : null}
                  />
                ))}
              </div>
            </div>
          </>
        )}
      </Box>
      <BoardTip ref={tip} onClose={hideTip} />
    </Box>
  );
}

