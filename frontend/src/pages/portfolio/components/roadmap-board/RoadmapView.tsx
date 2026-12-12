import React from 'react';
import { Box, CircularProgress, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import RoadmapBoard from './RoadmapBoard';
import { RoadmapFacts, RoadmapSettings } from './RoadmapSummary';
import type { RoadmapResponse, RoadmapScale, RoadmapSelection } from './types';

/**
 * The roadmap view of the planning page: the roadmap on opening, read in the browser's time zone,
 * its four facts, its settings and version in force, read only, then the board.
 */
export default function RoadmapView() {
  const { t } = useTranslation('portfolio');
  const [scale, setScale] = React.useState<RoadmapScale>('week');
  const [selection, setSelection] = React.useState<RoadmapSelection>(null);
  const tz = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);

  const { data, isLoading, error } = useQuery<RoadmapResponse>({
    queryKey: ['portfolio', 'planning', 'roadmap', tz],
    queryFn: async () => (await api.get('/portfolio/planning/roadmap', { params: { tz } })).data,
    retry: false,
  });

  if (isLoading) return <CircularProgress size={20} />;
  if (error || !data) {
    return (
      <Box role="alert" sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.secondary })}>
        {getApiErrorMessage(error, t, t('planning.board.loadFailed'))}
      </Box>
    );
  }
  return (
    <>
      <RoadmapFacts roadmap={data} />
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
      <RoadmapBoard roadmap={data} scale={scale} selection={selection} onSelect={setSelection} />
    </>
  );
}
