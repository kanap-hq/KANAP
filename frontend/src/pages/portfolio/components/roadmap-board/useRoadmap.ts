import React from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '../../../../api';
import type { RoadmapResponse } from './types';

/**
 * The roadmap on opening (`GET /portfolio/planning/roadmap`), read in the browser's time zone,
 * under one cache key for every screen that shows it.
 */
export function useRoadmap(enabled = true) {
  const tz = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);
  return useQuery<RoadmapResponse>({
    queryKey: ['portfolio', 'planning', 'roadmap', tz],
    queryFn: async () => (await api.get('/portfolio/planning/roadmap', { params: { tz } })).data,
    retry: false,
    enabled,
  });
}
