import React from 'react';
import { Box, Link, Stack, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { formatDecimal } from '../../../../i18n/formatters';
import { useLocale } from '../../../../i18n/useLocale';
import { lateEnds, lateHolders, proposalFacts, roadmapEnd, toComplete, type Holder } from './facts';
import { joinNames, listParts } from './listFormat';
import { formatDay, toDay } from './geometry';
import type { RoadmapResponse, RoadmapSettingsValue, RoadmapWho } from './types';
import { formatDateInWords } from '../../../../lib/dateFormat';

const K = 'planning.board';

/** A person by name, or a team (without the portfolio reports): never a number of persons. */
function whoName(who: RoadmapWho, roadmap: RoadmapResponse, t: TFunction): string {
  if (who.personId) {
    const person = roadmap.persons.find((p) => p.id === who.personId);
    const name = person ? [person.firstName, person.lastName].filter(Boolean).join(' ') : '';
    if (name) return name;
  }
  return roadmap.teams.find((team) => team.id === who.teamId)?.name ?? t(`${K}.noTeam`);
}

/** Whether a line of the block is cut: its text taller or wider than its box. */
function isCut(box: HTMLElement): boolean {
  return Array.from(box.querySelectorAll<HTMLElement>('.rf-value, .rf-sub'))
    .some((line) => line.scrollHeight > line.clientHeight + 1 || line.scrollWidth > line.clientWidth + 1);
}

/**
 * One fact: its title, its value on one line, a second line on two lines at most. When something
 * is still cut, the block takes the keyboard focus and shows the whole text in a tooltip.
 */
function Fact({ title, value, sub, alert, onOpen, open }: {
  title: string;
  value: React.ReactNode;
  sub: React.ReactNode;
  alert?: boolean;
  /** Opens the side panel that details the fact. */
  onOpen?: () => void;
  open?: boolean;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [cut, setCut] = React.useState(false);
  React.useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    const measure = () => setCut(isCut(box));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [value, sub]);
  const whole = cut ? <>{value}{sub ? <><br />{sub}</> : null}</> : '';
  return (
    <Tooltip title={whole} describeChild placement="bottom-start">
      <Box
        ref={ref}
        className={onOpen ? 'rf-fact rf-open' : 'rf-fact'}
        data-fact={onOpen ? 'open' : undefined}
        tabIndex={cut || onOpen ? 0 : undefined}
        {...(onOpen ? {
          role: 'button',
          'aria-expanded': !!open,
          onClick: onOpen,
          onKeyDown: (event: React.KeyboardEvent) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onOpen();
            }
          },
        } : {})}
      >
        <Typography className="rf-title">{title}</Typography>
        <Typography className={alert ? 'rf-value rf-alert' : 'rf-value'}>{value}</Typography>
        <Typography className="rf-sub">{sub || '\u00a0'}</Typography>
      </Box>
    </Tooltip>
  );
}

/** The four facts above the roadmap, on one line: each number is counted in `facts.ts`. */
export function RoadmapFacts({ roadmap, onToComplete, toCompleteOpen, onPerson }: {
  roadmap: RoadmapResponse;
  /** Opens the panel of a critical resource named (with the portfolio reports). */
  onPerson?: (personId: string) => void;
  /** Opens (or closes) the "to complete" panel; offered when there is something to complete. */
  onToComplete?: () => void;
  toCompleteOpen?: boolean;
}) {
  const { t } = useTranslation('portfolio');
  const locale = useLocale();
  const F = `${K}.facts`;

  const proposal = roadmap.launch === 'propose' ? proposalFacts(roadmap) : null;
  const ends = lateEnds(roadmap);
  const holders = lateHolders(roadmap);
  const end = roadmapEnd(roadmap);
  const missing = toComplete(roadmap);
  const projectName = (name: string | null) => name ?? t(`${K}.hiddenProject`);

  const lateValue = ends.withEnd === 0 ? t(`${F}.none`)
    : ends.late > 0 ? t(`${F}.lateEnds.value`, { late: ends.late, total: ends.withEnd })
      : t(`${F}.lateEnds.noneOf`, { total: ends.withEnd });
  const lateSub = ends.latest ? t(`${F}.lateEnds.latest`, { name: projectName(ends.latest.name), count: ends.latest.weeks }) : '';

  // A person named is a button that opens her panel; a team is plain text.
  const holderNode = (holder: Holder) => {
    const name = whoName(holder.who, roadmap, t);
    const personId = holder.who.personId;
    if (!onPerson || !personId) return t(`${F}.because.holder`, { name, count: holder.projects });
    const [before, after] = t(`${F}.because.holder`, { name: '\u0000', count: holder.projects }).split('\u0000');
    return (
      <React.Fragment key={personId}>
        {before}
        <Link component="button" type="button" className="rf-link" onClick={() => onPerson(personId)}>{name}</Link>
        {after}
      </React.Fragment>
    );
  };
  const becauseValue = holders.length ? holderNode(holders[0]) : t(`${F}.because.nobody`);
  const others = holders.slice(1);
  const becauseSub = others.length
    ? listParts(others.length, locale).map((part, i) => ('item' in part
      ? <React.Fragment key={i}>{holderNode(others[part.item])}</React.Fragment>
      : <React.Fragment key={i}>{part.text}</React.Fragment>))
    : '';

  const endValue = end.end ? formatDay(toDay(end.end), locale) : t(`${F}.end.noDate`);
  // The projects named, then those the person cannot read, counted once.
  const hiddenMissed = end.deadlinesMissed.filter((p) => p.name == null).length;
  const missedNames = [
    ...end.deadlinesMissed.flatMap((p) => (p.name == null ? [] : [p.name])),
    ...(hiddenMissed ? [t(`${F}.hiddenProjects`, { count: hiddenMissed })] : []),
  ];
  const endSub = end.deadlinesMissed.length
    ? t(`${F}.end.deadlinesMissed`, { count: end.deadlinesMissed.length, names: joinNames(missedNames, locale) })
    : '';

  const toCompleteLines = (['effortMissing', 'leadOnly', 'nobodyNamed', 'withoutCard', 'defaultAvailability'] as const)
    .filter((code) => missing[code] > 0)
    .map((code) => t(`${F}.toComplete.${code}`, { count: missing[code] }));

  return (
    // Four on a line, two per line when the room is narrower (the properties panel open): each fact
    // keeps the width to say its name. The dividers are the gap over the soft border colour.
    <Box sx={{ containerType: 'inline-size', mb: 1.5 }}>
    <Box
      sx={(theme) => {
        const k = theme.palette.kanap;
        return {
          display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '1px',
          '@container (max-width: 879px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
          border: `1px solid ${k.border.default}`, borderRadius: '8px', bgcolor: k.border.soft, overflow: 'hidden',
          '& .rf-fact': { px: '14px', py: '10px', minWidth: 0, bgcolor: k.bg.primary, outline: 'none' },
          '& .rf-fact:focus-visible': { boxShadow: `inset 0 0 0 2px ${theme.palette.primary.main}` },
          '& .rf-open': { cursor: 'pointer' },
          '& .rf-open:hover': { bgcolor: k.bg.hover },
          '& .rf-title, & .rf-value': { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
          // Two lines at most, then an ellipsis.
          '& .rf-sub': {
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere',
            fontSize: 12, color: k.text.secondary,
          },
          '& .rf-title': { fontSize: 12, color: k.text.tertiary },
          '& .rf-value': { fontSize: 15, fontWeight: 500, color: k.text.primary, fontVariantNumeric: 'tabular-nums' },
          '& .rf-alert': { color: k.roadmap.late },
          '& .rf-link': {
            font: 'inherit', color: 'inherit', verticalAlign: 'baseline', textDecorationStyle: 'dotted', textUnderlineOffset: '3px',
            '&:hover': { color: theme.palette.primary.main },
          },
        };
      }}
    >
      {proposal ? (
        <>
          <Fact
            title={t(`${K}.explore.differences`)}
            value={t(`${K}.explore.moved`, { earlier: proposal.earlier, later: proposal.later })}
            sub={t(`${K}.explore.unchanged`, { count: proposal.unchanged })}
          />
          <Fact
            title={t(`${K}.explore.deadlines`)}
            value={t(`${K}.explore.held`, { held: proposal.held, total: proposal.deadlines })}
            sub={endSub}
            alert={proposal.held < proposal.deadlines}
          />
        </>
      ) : (
        <>
          <Fact title={t(`${F}.lateEnds.title`)} value={lateValue} sub={lateSub} alert={ends.late > 0} />
          <Fact title={t(`${F}.because.title`)} value={becauseValue} sub={becauseSub} />
        </>
      )}
      <Fact title={t(`${F}.end.title`)} value={endValue} sub={proposal ? '' : endSub} />
      <Fact
        title={t(`${F}.toComplete.title`)}
        value={toCompleteLines[0] ?? t(`${F}.toComplete.nothing`)}
        sub={toCompleteLines.slice(1).join(', ')}
        onOpen={toCompleteLines.length ? onToComplete : undefined}
        open={toCompleteOpen}
      />
    </Box>
    </Box>
  );
}

/**
 * Read only, the value chosen must still read at a glance: MUI marks it with a pale fill only.
 * It keeps the primary text and a full border; the others stay tertiary.
 */
const segmentSx = (theme: Theme) => {
  const k = theme.palette.kanap;
  return {
    '& .MuiToggleButton-root': { py: 0.25, px: 1.25, fontWeight: 400 },
    '& .MuiToggleButton-root.Mui-disabled': { color: k.text.tertiary },
    '& .MuiToggleButton-root.Mui-disabled.Mui-selected': {
      color: k.text.primary, fontWeight: 500, bgcolor: k.bg.primary,
      boxShadow: `inset 0 0 0 1px ${k.text.secondary}`,
    },
  };
};

function Setting({ label, value, options, onChange, children }: {
  label: string;
  value: string;
  options: Array<[string, string]>;
  onChange?: (value: string) => void;
  children?: React.ReactNode;
}) {
  return (
    <Stack direction="row" alignItems="center" spacing={1}>
      <Typography sx={{ fontSize: 13, color: 'text.secondary', whiteSpace: 'nowrap' }}>{label}</Typography>
      <ToggleButtonGroup size="small" exclusive disabled={!onChange} value={value}
        onChange={(_, next) => { if (next != null) onChange?.(next); }} aria-label={label} sx={segmentSx}>
        {options.map(([v, text]) => <ToggleButton key={v} value={v}>{text}</ToggleButton>)}
      </ToggleButtonGroup>
      {children}
    </Stack>
  );
}

/** The three settings of the proposal, or the read-only settings of the version in force. */
export function RoadmapSettings({ roadmap, settings = roadmap.settings, onChange, children }: {
  roadmap: RoadmapResponse;
  settings?: RoadmapSettingsValue;
  onChange?: (settings: RoadmapSettingsValue) => void;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation('portfolio');
  const locale = useLocale();
  const S = `${K}.settings`;
  const yesNo: Array<[string, string]> = [['yes', t(`${S}.yes`)], ['no', t(`${S}.no`)]];
  const { version, notCounted } = roadmap;
  const author = version?.validatedBy ? [version.validatedBy.firstName, version.validatedBy.lastName].filter(Boolean).join(' ') : '';
  const date = version ? formatDateInWords(new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }), new Date(version.validatedAt), locale) : '';
  const versionText = !version ? t(`${S}.noVersion`)
    : author ? t(`${S}.versionBy`, { number: version.number, date, name: author })
      : t(`${S}.version`, { number: version.number, date });

  return (
    <Stack direction="row" alignItems="center" flexWrap="wrap" useFlexGap sx={{ mb: 1.5, columnGap: 3, rowGap: 1 }}>
      <Setting label={t(`${S}.maxParallel`)} value={String(settings.maxParallel)} onChange={onChange && ((v) => onChange({ ...settings, maxParallel: Number(v) }))}
        options={[['1', '1'], ['2', '2'], ['3', '3']]} />
      <Setting label={t(`${S}.allowPause`)} value={settings.allowPause ? 'yes' : 'no'}
        onChange={onChange && ((v) => onChange({ ...settings, allowPause: v === 'yes' }))} options={yesNo} />
      <Setting label={t(`${S}.countBusinessEffort`)} value={settings.countBusinessEffort ? 'yes' : 'no'}
        onChange={onChange && ((v) => onChange({ ...settings, countBusinessEffort: v === 'yes' }))} options={yesNo}>
        {!settings.countBusinessEffort && notCounted.businessDays > 0 && (
          <Typography sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}>
            {t(`${S}.notCounted`, { days: formatDecimal(notCounted.businessDays, locale, 1) })}
          </Typography>
        )}
      </Setting>
      {/* The version and the page's own controls keep to the right, on the second line when it wraps. */}
      <Stack direction="row" alignItems="center" spacing={2} sx={{ ml: 'auto' }}>
        {roadmap.launch === 'open' && <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>{versionText}</Typography>}
        {children}
      </Stack>
    </Stack>
  );
}
