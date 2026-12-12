import React from 'react';
import { Box, CircularProgress, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import PageHeader from '../../components/PageHeader';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import RoadmapBoard from './components/roadmap-board/RoadmapBoard';
import type { RoadmapResponse, RoadmapScale, RoadmapSelection } from './components/roadmap-board/types';

/**
 * The roadmap board on its own, read from the opening route in the browser's time zone. No menu
 * entry: the planning page that holds it comes with its facts, panel and settings.
 */
export default function RoadmapBoardPage() {
  const { t } = useTranslation('portfolio');
  const [scale, setScale] = React.useState<RoadmapScale>('week');
  const [selection, setSelection] = React.useState<RoadmapSelection>(null);
  const tz = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);

  const { data, isLoading, error } = useQuery<RoadmapResponse>({
    queryKey: ['portfolio', 'planning', 'roadmap', tz],
    queryFn: async () => (await api.get('/portfolio/planning/roadmap', { params: { tz } })).data,
    retry: false,
  });

  return (
    <Box>
      <PageHeader
        title={t('planning.board.title')}
        actions={data ? (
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
        ) : null}
      />
      {isLoading ? (
        <CircularProgress size={20} />
      ) : error ? (
        <Box role="alert" sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.secondary })}>
          {getApiErrorMessage(error, t, t('planning.board.loadFailed'))}
        </Box>
      ) : data ? (
        <RoadmapBoard roadmap={data} scale={scale} selection={selection} onSelect={setSelection} />
      ) : null}
    </Box>
  );
}
