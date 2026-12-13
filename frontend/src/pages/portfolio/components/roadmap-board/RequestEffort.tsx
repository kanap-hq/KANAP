import React from 'react';
import { Box, Button, CircularProgress, Divider, IconButton, Stack, TextField } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import AddIcon from '@mui/icons-material/Add';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import KanapDialog from '../../../../components/design/KanapDialog';
import FormattedNumberField from '../../../../components/inputs/FormattedNumberField';
import RelationAddPicker from '../../../../components/workspace/RelationAddPicker';
import { formatDecimal } from '../../../../i18n/formatters';
import { useLocale } from '../../../../i18n/useLocale';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import { distributeByCurrentWeights, distributeEvenly } from '../effortDistribution';
import type { Exploration, RequestShare, RoadmapResponse } from './types';
import { lostAccess } from './useExploration';
import { roadmapPath, useRequestSearchKey } from './useRoadmap';

const K = 'planning.board.request.';
const sides = ['it', 'business'] as const;
type Side = typeof sides[number];
type Request = NonNullable<Exploration['request']>;
type SourcePerson = RequestShare & {
  firstName: string | null; lastName: string | null; lead: boolean; availability: number | null;
};
type Draft = {
  ref: string; name: string; effortIt: number | null; effortBusiness: number | null;
  unreadable: Side[]; bands: Partial<Record<Side, { min: number; max: number | null }>>;
  it?: SourcePerson[]; business?: SourcePerson[];
};
type Props = {
  requestRef: string; roadmap: RoadmapResponse; current?: Request; disabled: boolean;
  onLostAccess: () => void; close: () => void; apply: (next: Request) => void;
};

export default function RequestEffort(props: Props) {
  const { t } = useTranslation('portfolio');
  const scope = useRequestSearchKey();
  const draft = useQuery({
    queryKey: [scope, 'draft', props.requestRef],
    gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => (await api.get<Draft>(roadmapPath + '/request', {
      params: { ref: props.requestRef }, signal,
    })).data,
  });
  // The participant or reporting rights can change without a new login. Drop the
  // previously named board immediately, even when the draft itself is readable.
  const revoked = lostAccess(draft.error) || (props.roadmap.readsPersons && !!draft.data && !draft.data.it);
  const { close, onLostAccess } = props;
  React.useEffect(() => {
    if (!revoked) return;
    close();
    onLostAccess();
  }, [revoked, close, onLostAccess]);
  if (revoked) return null;
  if (draft.data && !draft.error) return <Editor {...props} source={draft.data} />;
  return (
    <KanapDialog open title={t(K + 'title')} showSave={false} onClose={close} onSave={close}>
      {draft.error ? <Box role="alert">{getApiErrorMessage(draft.error, t, t('planning.board.loadFailed'))}</Box>
        : <CircularProgress size={20} />}
    </KanapDialog>
  );
}

type Row = RequestShare & { pinned?: boolean };
type Team = { days: number | null; rows?: Row[] };
const field = (side: Side) => side === 'it' ? 'effortIt' : 'effortBusiness';

function initial(source: Draft, current?: Request): Record<Side, Team> {
  const team = (side: Side) => ({
    days: current?.[field(side)] ?? source[field(side)],
    rows: source[side] && (current?.[side] ?? source[side]),
  });
  return { it: team('it'), business: team('business') };
}

function rebalance(rows: Row[], action: 'edit' | 'add' | 'remove' | 'equal') {
  const free = rows.filter((r) => !r.pinned).map((r) => r.personId);
  const rest = 100 - rows.reduce((sum, r) => sum + (r.pinned ? r.pct : 0), 0);
  if (action === 'equal' || (action === 'remove' && !free.length)) {
    const split = distributeEvenly(rows.map((r) => r.personId), 100);
    return rows.map(({ personId }) => ({ personId, pct: split[personId] }));
  }
  if (rest < 0) return rows;
  const split = action === 'add' ? distributeEvenly(free, rest) :
    distributeByCurrentWeights(free, rest, Object.fromEntries(rows.map((r) => [r.personId, r.pct])));
  return rows.map((r) => r.pinned ? r : { ...r, pct: split[r.personId] });
}

const invalidDays = (days: number | null) => days != null && (!Number.isFinite(days) || days < 0 || days > 99999999.99);
const invalidSplit = (rows?: Row[]) => !!rows?.length && rows.reduce((sum, r) => sum + r.pct, 0) !== 100;

function Editor({ source, current, roadmap, close, apply, disabled }: Props & { source: Draft }) {
  const { t } = useTranslation('portfolio');
  const [values, setValues] = React.useState(() => initial(source, current));
  const people = React.useMemo(() => {
    const available = new Map(roadmap.capacity.map((c) => [c.who.personId, c.daysPerWeek]));
    const all = new Map<string, { name: string; availability: number | null }>();
    if (!roadmap.readsPersons || !source.it) return all;
    for (const p of roadmap.persons) {
      if (p.ref) all.set(p.id, { name: [p.firstName, p.lastName].filter(Boolean).join(' '), availability: available.get(p.id) ?? 0 });
    }
    for (const p of [...source.it, ...(source.business ?? [])]) {
      all.set(p.personId, { name: [p.firstName, p.lastName].filter(Boolean).join(' '), availability: p.availability });
    }
    return all;
  }, [source, roadmap]);
  const ready = !disabled && sides.every((side) => !invalidDays(values[side].days) && !invalidSplit(values[side].rows));
  const save = () => {
    if (!ready) return;
    const next: Request = { ref: source.ref };
    for (const side of sides) {
      const { days, rows } = values[side];
      if (days !== source[field(side)]) next[field(side)] = days ?? 0;
      // Preserve the automatic mode and its lead-only warning until the team or its split changes.
      if (roadmap.readsPersons && rows && rows !== source[side]) {
        next[side] = rows.map(({ personId, pct }) => ({ personId, pct }));
      }
    }
    apply(next);
  };
  return (
    <KanapDialog open title={t(K + 'title')} subtitle={source.ref + ' · ' + source.name} sx={{ maxWidth: 720 }}
      titleAdornment={<Button variant="action" sx={{ ml: 'auto' }} onClick={() => setValues(initial(source))}>{t(K + 'reset')}</Button>}
      footerLeft={<Box sx={{ color: 'kanap.text.secondary', fontSize: 13 }}>{t(K + 'unchanged')}</Box>}
      onClose={close} saveDisabled={!ready} saveLabel={t(K + (current ? 'apply' : 'confirm'))} onSave={save}>
      <Stack spacing={2} divider={<Divider />}>
        {sides.map((side) => (
          <TeamEditor key={side} side={side} value={values[side]} source={source} people={people}
            named={roadmap.readsPersons} counted={side === 'it' || roadmap.settings.countBusinessEffort}
            update={(patch) => setValues((v) => ({ ...v, [side]: { ...v[side], ...patch } }))} />
        ))}
      </Stack>
    </KanapDialog>
  );
}

const numeric = { '& input': { textAlign: 'right', p: 1, fontSize: 14, fontVariantNumeric: 'tabular-nums' } };

function TeamEditor({ side, value, source, people, named, counted, update }: {
  side: Side; value: Team; source: Draft; named: boolean; counted: boolean;
  people: Map<string, { name: string; availability: number | null }>; update: (patch: Partial<Team>) => void;
}) {
  const { t } = useTranslation('portfolio');
  const locale = useLocale();
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const pickerId = React.useId();
  const { days } = value;
  const rows = named ? value.rows : undefined;
  const band = source.bands[side];
  const unit = t(K + 'unit');
  const team = t('dialogs.effortAllocation.effortTypes.' + side);
  const label = t('dialogs.convertToProject.fields.' + field(side));
  const fmt = (n: number) => formatDecimal(n, locale, 2) + ' ' + unit;
  const person = (id: string) => people.get(id)?.name || t(K + 'unnamed');
  const issue = invalidSplit(rows) ? t('dialogs.effortAllocation.validation.totalMustEqual100')
    : invalidDays(days) ? t(K + 'invalid') : null;
  const warnings: string[] = [];
  if (rows && days && days > 0) {
    if (!rows.length) warnings.push(t(K + 'unassigned', { days: fmt(days) }));
    for (const { personId, pct } of rows) {
      const capacity = people.get(personId)?.availability;
      if (pct && !capacity) warnings.push(t('planning.board.panel.' +
        (capacity == null ? 'noContributorCard' : 'noProjectCapacity'), { name: person(personId) }));
    }
    if (warnings.length && counted) warnings.push(t(K + 'unknownEnd'));
  }
  return (
    <Stack role="group" aria-label={team} spacing={1.25} sx={{ fontSize: 14 }}>
      <Stack direction="row" spacing={1} alignItems="center">
        <Box sx={{ flex: 1 }}>
          <Box component="strong" sx={{ fontSize: 16 }}>{team}</Box>
          {!counted && <Box component="span" sx={{ ml: 1, color: 'kanap.text.secondary' }}>{t(K + 'ignored')}</Box>}
          <Box sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
            {band ? t(K + (band.max == null ? 'openBand' : 'range'), { ...band, unit })
              : t(K + (source.unreadable.includes(side) ? 'band' : 'noEstimate'))}
          </Box>
        </Box>
        <FormattedNumberField size="small" value={days ?? ''} decimals={2} placeholder="0" error={invalidDays(days)}
          sx={{ ...numeric, width: 98 }} inputProps={{ 'aria-label': label }}
          onChange={(e) => update({ days: e.target.value === '' ? null : Number(e.target.value) })} />
        <Box>{unit}</Box>
      </Stack>
      {rows?.map((row, i) => {
        const name = person(row.personId);
        return (
          <Stack key={row.personId} direction="row" spacing={1} alignItems="center">
            <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
              {name}
              {source[side]?.some((p) => p.lead && p.personId === row.personId) &&
                <Box component="span" sx={{ ml: 1, fontSize: 13, color: 'kanap.text.secondary' }}>{t('dialogs.effortAllocation.chips.lead')}</Box>}
            </Box>
            <TextField size="small" value={row.pct} sx={{ ...numeric, width: 64 }}
              inputProps={{ 'aria-label': t(K + 'share', { name }), inputMode: 'numeric' }}
              onFocus={(e) => e.target.select()} onChange={(e) => {
                if (!/^\d{0,3}$/.test(e.target.value) || Number(e.target.value) > 100) return;
                const changed = rows.map((r, j) => i === j ? { ...r, pct: Number(e.target.value), pinned: true } : r);
                update({ rows: rebalance(changed, 'edit') });
              }} />
            <Box>%</Box>
            <Box sx={{ width: { xs: 64, sm: 98 }, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {fmt((days ?? 0) * row.pct / 100)}
            </Box>
            <IconButton size="small" aria-label={t(K + 'removePerson', { name })}
              onClick={() => update({ rows: rebalance(rows.filter((r) => r !== row), 'remove') })}>
              <CloseIcon sx={{ fontSize: 17 }} />
            </IconButton>
          </Stack>
        );
      })}
      {rows && <Stack direction="row" flexWrap="wrap" alignItems="center" justifyContent="space-between">
        <Button variant="action" startIcon={<AddIcon />} onClick={(e) => setAnchor(e.currentTarget)}>{t(K + 'addPerson')}</Button>
        {rows.length > 1 && <Button variant="action" onClick={() => update({ rows: rebalance(rows, 'equal') })}>
          {t(K + 'split')}
        </Button>}
        {anchor && <RelationAddPicker anchorEl={anchor} searchKey={'roadmap-people:' + pickerId}
          excludeIds={new Set(rows.map((r) => r.personId))} placeholder={t(K + 'searchPerson')} ariaLabel={t(K + 'addPerson')}
          search={async (q) => [...people].filter(([, p]) => p.name.toLocaleLowerCase().includes(q.toLocaleLowerCase()))
            .map(([id]) => ({ id, label: person(id) })).sort((a, b) => a.label.localeCompare(b.label, locale))}
          onClose={() => setAnchor(null)} onPick={({ id }) => {
            setAnchor(null);
            update({ rows: rebalance([...rows, { personId: id, pct: 0 }], 'add') });
          }} />}
      </Stack>}
      {issue && <Box role="alert" sx={{ color: 'error.main' }}>{issue}</Box>}
      {!issue && warnings.length > 0 && <Box role="status" sx={{ fontSize: 13, color: counted ? 'kanap.roadmap.late' : 'kanap.text.secondary' }}>{warnings.join(' ')}</Box>}
    </Stack>
  );
}
