import React from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, IconButton, Link, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { PropertyGroup, PropertyRow } from '../../../../components/design';
import { MONO_FONT_FAMILY } from '../../../../config/ThemeContext';
import { formatDecimal } from '../../../../i18n/formatters';
import { useLocale } from '../../../../i18n/useLocale';
import { buildItemPath } from '../../../../utils/item-ref';
import { formatDay, toDay } from './geometry';
import {
  completionHref,
  personLoad,
  toCompleteLines,
  whyDate,
  type PlaceHolding,
  type ProjectMention,
} from './panels';
import type { RoadmapResponse, RoadmapSelection, RoadmapWho } from './types';

const K = 'planning.board';
const P = `${K}.panel`;
/** Width of the panel, laid over the right edge of the timeline. */
export const PANEL_WIDTH = 320;

interface Words {
  t: TFunction;
  locale: string;
  roadmap: RoadmapResponse;
}

const day = (w: Words, ymd: string) => formatDay(toDay(ymd), w.locale);
const days = (w: Words, value: number) => formatDecimal(value, w.locale, 1);

function personName(roadmap: RoadmapResponse, personId: string): string {
  const person = roadmap.persons.find((p) => p.id === personId);
  return person ? [person.firstName, person.lastName].filter(Boolean).join(' ') : '';
}

/** A person by name; without the portfolio reports, her team ("the Applications team"). */
function whoText(w: Words, who: RoadmapWho): string {
  const name = who.personId ? personName(w.roadmap, who.personId) : '';
  if (name) return name;
  const team = w.roadmap.teams.find((candidate) => candidate.id === who.teamId)?.name;
  return team ? w.t(`${P}.team`, { name: team }) : w.t(`${P}.noTeam`);
}

/** A person, or a team by its name alone (a table cell). */
function whoName(w: Words, who: RoadmapWho): string {
  const name = who.personId ? personName(w.roadmap, who.personId) : '';
  return name || (w.roadmap.teams.find((candidate) => candidate.id === who.teamId)?.name ?? w.t(`${K}.noTeam`));
}

/** A project inside a sentence: its name, or "a project you cannot read". */
function projectText(w: Words, project: ProjectMention): string {
  return project.name ?? w.t(`${P}.hiddenProject`);
}

function holdersText(w: Words, holders: PlaceHolding[]): string {
  const shown = holders.slice(0, 3)
    .map((h) => w.t(`${P}.holder`, {
      project: h.hiddenCount ? w.t(`${P}.hiddenProjects`, { count: h.hiddenCount }) : projectText(w, h.project),
      who: whoText(w, h.who),
      weeks: h.weeks,
    }))
    .join(', ');
  const rest = holders.length - 3;
  return rest > 0 ? `${shown} ${w.t(`${P}.holdersMore`, { count: rest })}` : shown;
}

/** A project as a list names it: reference and name, a link when the page gives one. */
function ProjectLabel({ project, href }: { project: ProjectMention; href: string | null }) {
  const text = (
    <>
      {project.ref && <Box component="span" className="rp-ref">{project.ref}</Box>}
      {project.name}
    </>
  );
  return href ? <Link component={RouterLink} to={href} underline="hover">{text}</Link> : <span>{text}</span>;
}

const panelSx = (theme: Theme) => {
  const k = theme.palette.kanap;
  return {
    position: 'absolute', inset: 0, zIndex: 5, outline: 'none',
    boxSizing: 'border-box',
    bgcolor: k.bg.drawer, borderLeft: `1px solid ${k.border.default}`,
    fontSize: 13, color: k.text.primary,
    // The content keeps below the app bar while the page scrolls along the board; the cross stays
    // put while the content scrolls on its own.
    '& .rp-body': {
      position: 'sticky', top: 'var(--rp-top, 0px)', display: 'flex', flexDirection: 'column',
      maxHeight: 'min(100%, calc(100dvh - var(--rp-top, 0px) - 16px))',
    },
    '& .rp-scroll': { flex: '0 1 auto', minHeight: 0, overflowY: 'auto' },
    '& .rp-head': { display: 'flex', alignItems: 'flex-start', gap: 1, pl: '18px', pr: '40px', pt: '12px' },
    '& .rp-title': { flex: 1, minWidth: 0, m: 0, fontSize: 14, lineHeight: 1.43, fontWeight: 500, overflowWrap: 'anywhere' },
    '& .rp-ref': { fontFamily: MONO_FONT_FAMILY, fontSize: 12, color: k.text.tertiary, mr: '6px' },
    '& .rp-sub': { px: '18px', pt: '2px', fontSize: 12, color: k.text.secondary },
    '& .rp-section': { px: '18px', pt: '12px', pb: '4px', fontSize: 12, fontWeight: 500, color: k.text.tertiary },
    '& .rp-text': { px: '18px', py: '3px', fontSize: 13, lineHeight: 1.45 },
    '& .rp-alert': { color: k.roadmap.late },
    '& .rp-list': { listStyle: 'none', m: 0, px: '18px', py: '2px' },
    '& .rp-list li': { py: '2px', fontSize: 13, overflowWrap: 'anywhere' },
    '& .MuiTable-root': { mx: '12px', width: 'calc(100% - 24px)' },
    '& .MuiTableCell-root': { fontSize: 12, px: '6px', py: '4px', borderColor: k.border.soft, color: k.text.primary },
    '& .MuiTableCell-head': { fontWeight: 500, color: k.text.tertiary },
    '& .rp-num': { textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  } as const;
};

function ProjectPanel({ w, projectKey }: { w: Words; projectKey: string }) {
  const { t, roadmap } = w;
  const why = whyDate(roadmap, projectKey);
  if (!why) return null;
  const p = why.project;
  const meta = [
    t(`${P}.rank`, { rank: p.rank }),
    !why.hidden && p.score != null ? t(`${P}.score`, { score: formatDecimal(p.score, w.locale, 0) }) : '',
    t(p.started ? `${P}.started` : `${P}.notStarted`),
  ].filter(Boolean).join(' · ');

  const lines: Array<{ text: string; alert?: boolean }> = [];
  if (!p.start) lines.push({ text: p.reason ? t(`${K}.unscheduled`, { reason: t(`${K}.reasons.${p.reason.code}`) }) : t(`${K}.gap.unscheduled`) });
  for (const holder of why.heldBy) {
    lines.push({
      text: holder.days != null && holder.perWeek != null
        ? t(`${P}.heldByDays`, { who: whoText(w, holder.who), days: days(w, holder.days), perWeek: days(w, holder.perWeek) })
        : t(`${P}.heldBy`, { who: whoText(w, holder.who) }),
    });
  }
  if (why.waited.weeks > 0) {
    lines.push({
      text: why.waited.holders.length
        ? t(`${P}.waited`, { count: why.waited.weeks, holders: holdersText(w, why.waited.holders) })
        : t(`${P}.waitedAlone`, { count: why.waited.weeks }),
    });
  }
  if (why.waitBeforeWork > 0 && p.start && p.firstWork) {
    lines.push({ text: t(`${P}.waitBeforeWork`, { count: why.waitBeforeWork, start: day(w, p.start), firstWork: day(w, p.firstWork) }) });
  }
  if (why.paused.weeks > 0) {
    lines.push({
      text: why.paused.holders.length
        ? t(`${P}.paused`, { count: why.paused.weeks, holders: holdersText(w, why.paused.holders) })
        : t(`${P}.pausedAlone`, { count: why.paused.weeks }),
    });
  }
  if (p.servedFirst) lines.push({ text: t(`${P}.servedFirst`) });

  const deadline = why.deadline;
  const deadlineLines: Array<{ text: string; alert?: boolean }> = [];
  if (deadline) {
    const notHeld = deadline.state !== 'held';
    deadlineLines.push(deadline.state === 'missed'
      ? { text: t(`${P}.deadlineMissed`, { date: day(w, deadline.date), count: deadline.missedWeeks }), alert: true }
      : deadline.state === 'unscheduled'
        ? { text: t(`${P}.deadlineUnscheduled`, { date: day(w, deadline.date) }), alert: true }
        : { text: t(`${P}.deadlineHeld`, { date: day(w, deadline.date) }) });
    if (notHeld && deadline.missing.length) {
      const list = deadline.missing.map((m) => t(`${P}.deadlineMissingItem`, { days: days(w, m.days), who: whoText(w, m.who) })).join(', ');
      deadlineLines.push({ text: t(`${P}.deadlineMissing`, { list }) });
    }
    if (notHeld && deadline.servedBefore.length) {
      deadlineLines.push({ text: t(`${P}.deadlineServedBefore`, { names: deadline.servedBefore.map((m) => projectText(w, m)).join(', ') }) });
    }
  }

  const inForce = why.inForce;
  const inForceText = !inForce.date ? t(`${P}.inForce.none`)
    : inForce.code === 'late' ? t(`${P}.inForce.late`, { date: day(w, inForce.date), count: inForce.weeks })
      : inForce.code === 'holds' && inForce.weeks > 0 ? t(`${P}.inForce.early`, { date: day(w, inForce.date), count: inForce.weeks })
        : inForce.code === 'holds' ? t(`${P}.inForce.holds`, { date: day(w, inForce.date) })
          : t(`${P}.inForce.date`, { date: day(w, inForce.date) });

  const end = p.end ?? p.partialEnd;
  return (
    <>
      <Box className="rp-head">
        <Box component="h2" className="rp-title">
          {why.hidden ? t(`${K}.hiddenProject`) : (
            <ProjectLabel project={{ key: p.key, ref: p.ref, name: p.name }} href={p.ref ? buildItemPath('project', p.ref) : null} />
          )}
        </Box>
      </Box>
      <Box className="rp-sub">{meta}</Box>
      <PropertyGroup sx={{ pt: '8px' }}>
        <PropertyRow label={t(`${P}.fields.status`)}>{t(`statuses.project.${p.status}`)}</PropertyRow>
        <PropertyRow label={t(`${P}.fields.mode`)}>{t(`${P}.modes.${p.mode}`)}</PropertyRow>
        <PropertyRow label={t(`${P}.fields.start`)}>{p.start ? day(w, p.start) : t(`${K}.gap.unscheduled`)}</PropertyRow>
        <PropertyRow label={t(`${P}.fields.firstWork`)}>{p.firstWork ? day(w, p.firstWork) : t(`${K}.gap.unscheduled`)}</PropertyRow>
        <PropertyRow label={t(`${P}.fields.end`)}>{end ? day(w, end) : t(`${K}.gap.unknownEnd`)}</PropertyRow>
      </PropertyGroup>
      <Typography component="h3" className="rp-section">{t(`${P}.whyTitle`)}</Typography>
      {lines.map((line, index) => <Typography key={index} className={line.alert ? 'rp-text rp-alert' : 'rp-text'}>{line.text}</Typography>)}
      <Typography className={inForce.code === 'late' ? 'rp-text rp-alert' : 'rp-text'}>{inForceText}</Typography>
      {deadlineLines.length > 0 && (
        <>
          <Typography component="h3" className="rp-section">{t(`${P}.sections.deadline`)}</Typography>
          {deadlineLines.map((line, index) => <Typography key={index} className={line.alert ? 'rp-text rp-alert' : 'rp-text'}>{line.text}</Typography>)}
        </>
      )}
      {why.blockers.length > 0 && (
        <>
          <Typography component="h3" className="rp-section">{t(`${P}.sections.blockers`)}</Typography>
          <ul className="rp-list">
            {why.blockers.map((b) => <li key={b.key}>{b.name ? <ProjectLabel project={b} href={null} /> : t(`${K}.hiddenProject`)}</li>)}
          </ul>
        </>
      )}
      {why.load.length > 0 && (
        <>
          <Typography component="h3" className="rp-section">{t(`${P}.sections.load`)}</Typography>
          <Table size="small" sx={{ mb: 2 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t(roadmap.readsPersons ? `${P}.table.person` : `${P}.table.team`)}</TableCell>
                <TableCell className="rp-num">{t(`${P}.table.days`)}</TableCell>
                <TableCell className="rp-num">{t(`${P}.table.until`)}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {why.load.map((line) => (
                <TableRow key={`${line.who.personId ?? ''}|${line.who.teamId ?? ''}`}>
                  <TableCell>{whoName(w, line.who)}</TableCell>
                  <TableCell className="rp-num">{days(w, line.days)}</TableCell>
                  <TableCell className="rp-num">{formatDay(toDay(line.to) + 4, w.locale)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </>
  );
}

function PersonPanel({ w, personId, canOpenContributors }: { w: Words; personId: string; canOpenContributors: boolean }) {
  const { t, roadmap } = w;
  const person = personLoad(roadmap, personId);
  if (!person) return null;
  const name = personName(roadmap, personId);
  const team = roadmap.teams.find((candidate) => candidate.id === person.teamId)?.name ?? t(`${K}.noTeam`);
  const href = canOpenContributors && person.ref ? buildItemPath('contributor', person.ref) : null;
  const sub = [
    team,
    person.daysPerWeek != null ? t(`${K}.daysPerWeek`, { days: days(w, person.daysPerWeek) }) : '',
    person.defaultAvailability ? t(`${P}.person.defaultAvailability`) : '',
  ].filter(Boolean).join(' · ');
  const hiddenHeld = person.holds.filter((p) => !p.name).length;
  const heldNames = [
    ...person.holds.flatMap((p) => (p.name ? [p.name] : [])),
    ...(hiddenHeld ? [t(`${K}.facts.hiddenProjects`, { count: hiddenHeld })] : []),
  ].join(', ');
  return (
    <>
      <Box className="rp-head">
        <Box component="h2" className="rp-title">
          {href ? (
            <Link component={RouterLink} to={href} underline="hover">
              {person.ref && <Box component="span" className="rp-ref">{person.ref}</Box>}
              {name}
            </Link>
          ) : name}
        </Box>
      </Box>
      <Box className="rp-sub">{sub}</Box>
      <Box sx={{ pt: 1 }} />
      {person.holds.length > 0 && (
        <Typography className="rp-text rp-alert">{t(`${P}.person.holds`, { count: person.holds.length, names: heldNames })}</Typography>
      )}
      {!person.busyToHorizon && (
        <Typography className="rp-text">
          {person.projects.length === 0 ? t(`${P}.person.noLoad`)
            : person.halfFreeFrom ? t(`${P}.person.freeFrom`, { date: day(w, person.halfFreeFrom) })
              : t(`${P}.person.freeNow`)}
        </Typography>
      )}
      {person.projects.length > 0 && (
        <>
          <Typography component="h3" className="rp-section">{t(`${P}.sections.projects`)}</Typography>
          <Table size="small" sx={{ mb: 2 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t(`${P}.table.project`)}</TableCell>
                <TableCell className="rp-num">{t(`${P}.table.days`)}</TableCell>
                <TableCell className="rp-num">{t(`${P}.table.until`)}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {person.projects.map((line) => (
                <TableRow key={line.project.key}>
                  <TableCell>{line.project.name ? <ProjectLabel project={line.project} href={null} /> : t(`${K}.hiddenProject`)}</TableCell>
                  <TableCell className="rp-num">{days(w, line.days)}</TableCell>
                  <TableCell className="rp-num">{day(w, line.until)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </>
  );
}

function ToCompletePanel({ w, canOpenContributors }: { w: Words; canOpenContributors: boolean }) {
  const { t } = w;
  const lines = toCompleteLines(w.roadmap);
  return (
    <>
      <Box className="rp-head"><Box component="h2" className="rp-title">{t(`${K}.facts.toComplete.title`)}</Box></Box>
      {lines.length === 0 && <Typography className="rp-text" sx={{ pt: 1 }}>{t(`${K}.facts.toComplete.nothing`)}</Typography>}
      {lines.map((line) => {
        const count = line.projects.length + line.hiddenProjects + line.persons.reduce((sum, p) => sum + p.who.persons, 0);
        return (
          <React.Fragment key={line.code}>
            <Typography component="h3" className="rp-section">{t(`${K}.facts.toComplete.${line.code}`, { count })}</Typography>
            <ul className="rp-list">
              {line.projects.map((project) => (
                <li key={project.key}><ProjectLabel project={project} href={completionHref(line.target, project.ref, canOpenContributors)} /></li>
              ))}
              {line.hiddenProjects > 0 && <li>{t(`${K}.facts.hiddenProjects`, { count: line.hiddenProjects })}</li>}
              {line.persons.map(({ who, ref }) => {
                const href = completionHref(line.target, ref, canOpenContributors);
                const text = who.personId ? whoText(w, who) : `${whoText(w, who)} · ${t(`${K}.persons`, { count: who.persons })}`;
                return (
                  <li key={`${who.personId ?? ''}|${who.teamId ?? ''}`}>
                    {href ? <Link component={RouterLink} to={href} underline="hover">{text}</Link> : text}
                  </li>
                );
              })}
            </ul>
          </React.Fragment>
        );
      })}
      <Box sx={{ pb: 2 }} />
    </>
  );
}

export interface RoadmapPanelProps {
  roadmap: RoadmapResponse;
  selection: NonNullable<RoadmapSelection>;
  onClose: () => void;
  /** Take the keyboard focus once drawn (a panel opened by the page's address), so Escape closes it. */
  focusOnOpen?: boolean;
  /** Whether the person may open a contributor's page (the persons named, and the portfolio settings in read). */
  canOpenContributors: boolean;
}

/**
 * The side panel of the roadmap, not modal: why a project ends when it does, what a person
 * carries, or what to complete. It lies over the right edge of the timeline; the board stays in
 * use beside it. Closed by its cross and by Escape (handled by the page).
 */
export default function RoadmapPanel({ roadmap, selection, onClose, focusOnOpen = false, canOpenContributors }: RoadmapPanelProps) {
  const { t } = useTranslation('portfolio');
  const locale = useLocale();
  const w: Words = { t, locale, roadmap };
  const ref = React.useRef<HTMLElement>(null);
  // The panel's content sticks under whatever covers the top of the page's scroll area (the app
  // bar), measured once drawn and again when the window is resized.
  React.useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return undefined;
    const measure = () => {
      let scroller: HTMLElement | null = panel.parentElement;
      while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
      const scrollTop = scroller ? scroller.getBoundingClientRect().top : 0;
      const bar = document.querySelector('.MuiAppBar-positionFixed')?.getBoundingClientRect().bottom ?? 0;
      panel.style.setProperty('--rp-top', `${Math.max(0, bar - scrollTop)}px`);
    };
    measure();
    if (focusOnOpen) panel.focus({ preventScroll: true });
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const label = selection.kind === 'project' ? t(`${P}.whyTitle`)
    : selection.kind === 'person' ? t(`${P}.person.title`) : t(`${K}.facts.toComplete.title`);
  return (
    <Box component="aside" ref={ref} tabIndex={-1} aria-label={label} sx={panelSx} data-testid="roadmap-panel">
      <Box className="rp-body">
        <IconButton
          size="small"
          aria-label={t('common:buttons.close')}
          title={t('common:buttons.close')}
          onClick={onClose}
          sx={{ position: 'absolute', top: 6, right: 6, zIndex: 1 }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
        <Box className="rp-scroll">
          {selection.kind === 'project' && <ProjectPanel w={w} projectKey={selection.key} />}
          {selection.kind === 'person' && <PersonPanel w={w} personId={selection.key} canOpenContributors={canOpenContributors} />}
          {selection.kind === 'missing' && <ToCompletePanel w={w} canOpenContributors={canOpenContributors} />}
        </Box>
      </Box>
    </Box>
  );
}
