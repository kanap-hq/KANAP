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
import { arrivalOf, type ArrivalMiss } from './panels';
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
  const tz = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);
  const [searchParams] = useSearchParams();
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
      setMiss(null);
    } else setMiss(arrival.miss);
  }, [data, askedProject, askedContributor]);

  const select = React.useCallback((next: RoadmapSelection) => {
    setSelection(next);
    setMiss(null);
  }, []);
  const close = React.useCallback(() => {
    const key = selection?.kind === 'project' ? selection.key : selection?.kind === 'person' ? `p:${selection.key}` : null;
    select(null);
    // The focus goes back to the row the panel explained, when it is still drawn.
    if (key) document.querySelector<HTMLElement>(`[data-row="${key}"]`)?.focus({ preventScroll: true });
  }, [selection, select]);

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
        if (event.key === 'Escape' && selection) select(null);
      }}
    >
      <RoadmapFacts
        roadmap={data}
        toCompleteOpen={selection?.kind === 'missing'}
        onToComplete={() => select(selection?.kind === 'missing' ? null : { kind: 'missing', key: 'missing' })}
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
        panel={selection ? <RoadmapPanel roadmap={data} selection={selection} onClose={close} canOpenContributors={canOpenContributors} /> : null}
      />
    </Box>
  );
}
