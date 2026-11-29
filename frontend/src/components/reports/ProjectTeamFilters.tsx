import React, { useMemo } from 'react';
import { Box } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import MultiChoiceField from '../fields/MultiChoiceField';
import { useHeldChoices } from '../fields/useHeldChoices';
import { ReportFilter, reportFilterSelectSx } from './ReportLayout';

export type ReportFilterProject = { id: string; ref: string; name: string; status: string };
export type ReportFilterTeam = { id: string; name: string };
export type ReportFilterValues = { projects: ReportFilterProject[]; teams: ReportFilterTeam[] };

/** A project no longer in play: listed after the open ones, and read in a quieter tone. */
const CLOSED_PROJECT_STATUSES = new Set(['done', 'cancelled']);
const closedRank = (status: string) => (status === 'cancelled' ? 2 : status === 'done' ? 1 : 0);

/**
 * The projects and teams a portfolio report can be narrowed to. They come from the reports'
 * own endpoint, under the reports' permission: a report reader may see neither the project
 * list nor the team settings. Projects arrive open first, then done, then cancelled.
 */
export function useReportFilterValues() {
  return useQuery<ReportFilterValues>({
    queryKey: ['portfolio-report-filter-values'],
    queryFn: async () => (await api.get<ReportFilterValues>('/portfolio/reports/filter-values')).data,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * A comma-separated list of identifiers coming from another page's link. It is an initial
 * value: the user is free to change it, and the URL is never rewritten.
 */
export const idsFromParams = (params: URLSearchParams, key: string): string[] =>
  String(params.get(key) || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

/** The identifiers a multi-select holds, as the endpoints and the report URLs take them. */
export const idsParam = (ids: string[], all = false): string | undefined =>
  all || ids.length === 0 ? undefined : ids.join(',');

export const projectOptionLabel = (project: ReportFilterProject): string =>
  project.ref ? `${project.ref} · ${project.name}` : project.name;

type FilterProps<TOption> = {
  /** Undefined while the values load. */
  options: TOption[] | undefined;
  value: string[];
  onChange: (ids: string[]) => void;
  /** The values could not be read: the field stops waiting and its list says so. */
  failed?: boolean;
};

/** Projects, searchable by reference or name. Nothing selected reads as every project. */
export function ProjectFilter({ options, value, onChange, failed = false }: FilterProps<ReportFilterProject>) {
  const { t } = useTranslation(['portfolio', 'common']);
  // The endpoint already lists the open projects first; the order is kept here too, stable, so
  // a closed project never sits among the ones in play.
  const ordered = useMemo(
    () => (options ? [...options].sort((a, b) => closedRank(a.status) - closedRank(b.status)) : undefined),
    [options],
  );
  const { selected, toIds, isWaiting } = useHeldChoices(ordered, value, (id, name) => ({ id, ref: '', name, status: '' }), failed);
  const label = t('reports.weekly.filters.project');

  return (
    <ReportFilter label={label} width={260} fixedWidth>
      <MultiChoiceField<ReportFilterProject>
        size="small"
        windowed
        options={ordered ?? []}
        getOptionWaiting={isWaiting}
        loading={!ordered && !failed}
        loadError={!ordered && failed ? t('common:messages.loadFailed') : undefined}
        value={selected}
        onChange={(next) => onChange(toIds(next))}
        getOptionLabel={projectOptionLabel}
        getOptionKey={(option) => option.id}
        isOptionEqualToValue={(option, current) => option.id === current.id}
        renderOption={(option) => (
          <Box component="span" sx={{ color: CLOSED_PROJECT_STATUSES.has(option.status) ? 'kanap.text.tertiary' : 'kanap.text.primary' }}>
            {projectOptionLabel(option)}
          </Box>
        )}
        allLabel={t('reports.weekly.filters.allProjects')}
        noOptionsText={t('reports.weekly.filters.noProjectMatch')}
        ariaLabel={label}
        sx={reportFilterSelectSx}
      />
    </ReportFilter>
  );
}

/** Teams. Nothing selected reads as every team. */
export function TeamFilter({ options, value, onChange, failed = false }: FilterProps<ReportFilterTeam>) {
  const { t } = useTranslation(['portfolio', 'common']);
  const { selected, toIds, isWaiting } = useHeldChoices(options, value, (id, name) => ({ id, name }), failed);
  const label = t('reports.weekly.filters.team');

  return (
    <ReportFilter label={label} fixedWidth>
      <MultiChoiceField<ReportFilterTeam>
        size="small"
        options={options ?? []}
        getOptionWaiting={isWaiting}
        loading={!options && !failed}
        loadError={!options && failed ? t('common:messages.loadFailed') : undefined}
        value={selected}
        onChange={(next) => onChange(toIds(next))}
        getOptionLabel={(option) => option.name}
        getOptionKey={(option) => option.id}
        isOptionEqualToValue={(option, current) => option.id === current.id}
        allLabel={t('reports.weekly.filters.allTeams')}
        ariaLabel={label}
        sx={reportFilterSelectSx}
      />
    </ReportFilter>
  );
}
