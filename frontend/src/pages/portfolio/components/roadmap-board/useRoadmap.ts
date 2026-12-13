import React from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '../../../../api';
import { useAuth } from '../../../../auth/AuthContext';
import type { RoadmapResponse } from './types';

export const roadmapPath = '/portfolio/planning/roadmap';

export function useRoadmapScope() {
  const { profile, hasLevel } = useAuth();
  return [
    profile?.id, hasLevel('portfolio_reports', 'reader'), hasLevel('portfolio_projects', 'member'),
    hasLevel('portfolio_planning', 'admin'), hasLevel('portfolio_requests', 'reader'),
  ].join(':');
}

export function useRequestSearchKey() {
  return 'roadmap-requests:' + useRoadmapScope();
}

/**
 * The roadmap on opening (`GET /portfolio/planning/roadmap`), read in the browser's time zone,
 * under one cache key for every screen that shows it.
 */
export function useRoadmap(enabled = true) {
  const tz = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);
  const scope = useRoadmapScope();
  const queryKey = ['portfolio', 'planning', 'roadmap', tz, scope];
  const query = useQuery<RoadmapResponse>({
    queryKey,
    queryFn: async () => (await api.get(roadmapPath, { params: { tz } })).data,
    retry: false,
    enabled,
  });
  return { ...query, queryKey, tz };
}
