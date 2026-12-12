import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, CircularProgress, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { useAuth } from '../../../../auth/AuthContext';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import RoadmapBoard from './RoadmapBoard';
import RoadmapPanel from './RoadmapPanel';
import { RoadmapFacts, RoadmapSettings } from './RoadmapSummary';
import { arrivalOf, personLoad, type ArrivalMiss } from './panels';
import type { RoadmapResponse, RoadmapScale, RoadmapSelection } from './types';

/**
 * The roadmap view of the planning page: the roadmap on opening, read in the browser's time zone,
 * its four facts, its settings and version in force, read only, then the board and its side panel.
 * `?project=PRJ-12` or `?contributor=MEM-4` selects that row on arrival and opens its panel.
 */
export default function RoadmapView() {
  const { t } = useTranslation('portfolio');
  const { hasLevel } = useAuth();
  const [scale, setScale] = React.useState<RoadmapScale>('week');
  const [selection, setSelection] = React.useState<RoadmapSelection>(null);
  const [miss, setMiss] = React.useState<ArrivalMiss | null>(null);
  /** A selection made by the address, still to bring into view and to give the focus to. */
  const [arrival, setArrival] = React.useState(false);
  const tz = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);
  const [searchParams, setSearchParams] = useSearchParams();
  const askedProject = searchParams.get('project');
  const askedContributor = searchParams.get('contributor');

  const { data, isLoading, error } = useQuery<RoadmapResponse>({
    queryKey: ['portfolio', 'planning', 'roadmap', tz],
    queryFn: async () => (await api.get('/portfolio/planning/roadmap', { params: { tz } })).data,
    retry: false,
  });

  // The address is read once per reference asked, on the first answer: a refetch does not
  // reopen a panel the person closed.
  const handled = React.useRef<string | null>(null);
  React.useEffect(() => {
    const asked = `${askedProject ?? ''}|${askedContributor ?? ''}`;
    if (!data || handled.current === asked) return;
    handled.current = asked;
    const arrival = arrivalOf(data, { project: askedProject, contributor: askedContributor });
    if (!arrival) return;
    if ('selection' in arrival) {
      setSelection(arrival.selection);
      setArrival(true);
      setMiss(null);
    } else setMiss(arrival.miss);
  }, [data, askedProject, askedContributor]);

  const select = React.useCallback((next: RoadmapSelection) => {
    setSelection(next);
    setArrival(false);
    setMiss(null);
  }, []);
  const close = React.useCallback(() => {
    const key = selection?.kind === 'project' ? selection.key : selection?.kind === 'person' ? `p:${selection.key}` : null;
    select(null);
    // The address no longer asks for what was closed.
    if (searchParams.has('project') || searchParams.has('contributor')) {
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete('project');
        next.delete('contributor');
        return next;
      }, { replace: true });
    }
    // The focus goes back to what opened the panel: its row, the "to complete" fact, or else the
    // row of the board that takes the Tab.
    const target = key ? document.querySelector<HTMLElement>(`[data-row="${key}"]`)
      : selection?.kind === 'missing' ? document.querySelector<HTMLElement>('[data-fact="open"]') : null;
    (target ?? document.querySelector<HTMLElement>('.rb-row[tabindex="0"]'))?.focus({ preventScroll: true });
  }, [selection, select, searchParams, setSearchParams]);

  // A selection the answer no longer holds (after a reload) closes its panel.
  const vanished = !!data && !!selection && (
    (selection.kind === 'project' && !data.projects.some((p) => p.key === selection.key))
    || (selection.kind === 'person' && !personLoad(data, selection.key)));
  React.useEffect(() => {
    if (vanished) select(null);
  }, [vanished, select]);

  if (isLoading) return <CircularProgress size={20} />;
  if (error || !data) {
    return (
      <Box role="alert" sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.secondary })}>
        {getApiErrorMessage(error, t, t('planning.board.loadFailed'))}
      </Box>
    );
  }
  const canOpenContributors = data.readsPersons && hasLevel('portfolio_settings', 'reader');
  const missText = miss && (miss.kind === 'contributor' ? t('planning.board.arrival.contributor')
    : miss.code === 'unknown' ? t('planning.board.arrival.project')
      : t('planning.board.arrival.projectBecause', { reason: t(`planning.board.arrival.reasons.${miss.code}`) }));

  return (
    <Box
      onKeyDown={(event) => {
        if (event.key === 'Escape' && selection) close();
      }}
    >
      <RoadmapFacts
        roadmap={data}
        toCompleteOpen={selection?.kind === 'missing'}
        onToComplete={() => (selection?.kind === 'missing' ? close() : select({ kind: 'missing', key: 'missing' }))}
      />
      <RoadmapSettings roadmap={data}>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={scale}
          aria-label={t('planning.board.scale.label')}
          onChange={(_, value: RoadmapScale | null) => {
            if (value) setScale(value);
          }}
        >
          <ToggleButton value="week">{t('planning.board.scale.week')}</ToggleButton>
          <ToggleButton value="month">{t('planning.board.scale.month')}</ToggleButton>
        </ToggleButtonGroup>
      </RoadmapSettings>
      {missText && (
        <Box role="status" sx={(theme) => ({ mb: 1, fontSize: 13, color: theme.palette.kanap.text.secondary })}>{missText}</Box>
      )}
      <RoadmapBoard
        roadmap={data}
        scale={scale}
        selection={selection}
        onSelect={select}
        reveal={arrival}
        onRevealed={() => setArrival(false)}
        panel={selection && !vanished ? (
          <RoadmapPanel
            // A new instance per selection: its scroll starts at the top.
            key={`${selection.kind}:${selection.key}`}
            roadmap={data}
            selection={selection}
            onClose={close}
            focusOnOpen={arrival}
            canOpenContributors={canOpenContributors}
          />
        ) : null}
      />
    </Box>
  );
}
