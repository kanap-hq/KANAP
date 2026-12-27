import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Alert, Box, Button,
  IconButton, Stack, Tab, Tabs, type Theme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import PageHeader from '../../components/PageHeader';
import { KanapDialog } from '../../components/design';
import UserSelect from '../../components/fields/UserSelect';
import MultiChoiceField from '../../components/fields/MultiChoiceField';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../i18n/useLocale';
import { formatFigure } from './figures';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { MONO_FONT_FAMILY } from '../../config/ThemeContext';
import {
  filterContributorsByEmploymentType, groupContributorsByTeam, sortGroupIds, UNASSIGNED_GROUP,
} from './contributorsOrdering';
import { buildItemPath, formatItemRef } from '../../utils/item-ref';
import { useLocalStorageState } from '../../hooks/useLocalStorageState';
import ContributorsSkillsMatrix, { type MatrixExportAction } from './components/ContributorsSkillsMatrix';
import ExportFormatButton from '../../components/csv/ExportFormatButton';
import ContributorsOrgChart from './components/ContributorsOrgChart';
import { useCatalogLocale } from '../../hooks/useLocalizedTaskTypes';
import { employmentTypeLabel } from '../../utils/employmentTypeLocalization';
import { ORG_CHART_PARAMS } from './orgChart';
import type { SkillOption } from './components/ContributorSkillsTab';

interface Contributor {
  id: string;
  item_number: number;
  user_id: string;
  user_display_name: string;
  user_email: string;
  areas_of_expertise: string[];
  skills: { skill_id: string; proficiency: number }[];
  project_availability: number;
  notes?: string;
  team_id?: string | null;
  team_name?: string;
  employment_type_id?: string | null;
  employment_type_name?: string | null;
  job_title?: string | null;
  user_status?: string | null;
  manager_user_id?: string | null;
}

/** The action a view hands up to the page header: the matrix export, or the org chart's print. */
type ViewAction = MatrixExportAction | { label: string; run: () => void };

interface Team {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  member_count: number;
}

interface EmploymentType {
  id: string;
  name: string;
  is_active: boolean;
  is_system?: boolean;
}

interface ContributorTimeStats {
  avgProjectDays: number;
  avgTotalDays: number;
}

const contributorPath = (contributor: Contributor) => (
  buildItemPath('contributor', formatItemRef('contributor', contributor.item_number))
);

const statSx = {
  fontFamily: MONO_FONT_FAMILY,
  fontSize: 12,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
} as const;

type ViewKey = 'list' | 'matrix' | 'org';

const VIEW_STORAGE_KEY = 'kanap.contributors.view';

const viewTabSx = (active: boolean) => (theme: Theme) => ({
  minHeight: 'auto',
  px: 0,
  py: '4px',
  mr: '20px',
  minWidth: 'auto',
  textTransform: 'none' as const,
  fontSize: 13,
  lineHeight: 1.35,
  fontWeight: active ? 500 : 400,
  color: active ? theme.palette.kanap.teal : theme.palette.kanap.text.secondary,
  '&:hover': { color: active ? theme.palette.kanap.teal : theme.palette.kanap.text.primary },
});

/** A choice of the team and contract type filters. */
type FilterOption = { id: string; name: string };

export default function ContributorsPage() {
  const navigate = useNavigate();
  const { hasLevel } = useAuth();
  const { t } = useTranslation(['portfolio', 'common', 'errors']);
  const catalogLocale = useCatalogLocale();
  const locale = useLocale();
  const canEdit = hasLevel('portfolio_settings', 'member');

  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The teams ticked (team ids, or the unassigned group) and the contract types ticked; none: all of them.
  const [filterTeamIds, setFilterTeamIds] = useState<string[]>([]);
  const [filterEmploymentTypeIds, setFilterEmploymentTypeIds] = useState<string[]>([]);
  const [collapsedTeams, setCollapsedTeams] = useState<Record<string, boolean>>({});

  // The URL owns the view so a matrix link can be shared; localStorage only
  // remembers the last choice when the address carries no ?view=.
  const [searchParams, setSearchParams] = useSearchParams();
  const [storedView, setStoredView] = useLocalStorageState<ViewKey>(VIEW_STORAGE_KEY, 'list');
  const urlView = searchParams.get('view');
  const view: ViewKey = urlView === 'matrix' || urlView === 'org' || urlView === 'list' ? urlView : storedView;

  // `?add=<user id>` (the roadmap's shortcut for a person without a card) opens the add dialog on
  // that person; nothing is written before its Add. The address forgets it once read.
  const askedUserId = searchParams.get('add');
  useEffect(() => {
    if (!askedUserId) return;
    if (canEdit) {
      setSelectedUserId(askedUserId);
      setAddDialogOpen(true);
    }
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('add');
      return next;
    }, { replace: true });
  }, [askedUserId, canEdit, setSearchParams]);

  // Each view owns its own action (export for the matrix, print for the org
  // chart) and hands it up here, so it sits with the other page actions instead
  // of floating over the content.
  const [viewAction, setViewAction] = useState<ViewAction | null>(null);
  const handleActionChange = useCallback((action: ViewAction | null) => {
    setViewAction(action);
  }, []);

  const changeView = useCallback((next: ViewKey) => {
    setStoredView(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'list') params.delete('view');
    else params.set('view', next);
    // The org chart's own parameters mean nothing anywhere else.
    if (next !== 'org') for (const key of ORG_CHART_PARAMS) params.delete(key);
    setSearchParams(params, { replace: true });
  }, [searchParams, setSearchParams, setStoredView]);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['portfolio-contributors'],
    queryFn: async () => {
      const res = await api.get('/portfolio/team-members');
      return (res.data?.items || []) as Contributor[];
    },
  });

  const { data: teamsData } = useQuery({
    queryKey: ['portfolio-teams'],
    queryFn: async () => {
      const res = await api.get('/portfolio/teams');
      return (res.data || []) as Team[];
    },
  });

  const { data: employmentTypesData } = useQuery({
    queryKey: ['portfolio-employment-types'],
    queryFn: async () => {
      const res = await api.get('/portfolio/employment-types');
      return (res.data || []) as EmploymentType[];
    },
  });

  const { data: timeStatsData } = useQuery({
    queryKey: ['portfolio-contributors-time-stats'],
    queryFn: async () => {
      const res = await api.get('/portfolio/team-members/time-stats');
      return (res.data?.stats || {}) as Record<string, ContributorTimeStats>;
    },
  });

  const { data: skillsData } = useQuery({
    queryKey: ['portfolio-skills'],
    queryFn: async () => (await api.get('/portfolio/skills')).data as { items: SkillOption[] },
    enabled: view === 'matrix',
  });

  const teams = teamsData || [];
  const employmentTypes = employmentTypesData || [];
  const skills = skillsData?.items || [];

  // Filtering upstream of the views keeps the list and the matrix coherent
  // through one code path; the matrix only knows about the team filter. The org
  // chart is deliberately left out: a reporting line crosses teams, and it
  // carries its own contract-type pills.
  const contributors = useMemo(
    () => filterContributorsByEmploymentType(data || [], filterEmploymentTypeIds),
    [data, filterEmploymentTypeIds],
  );

  const getTeamName = useCallback((groupId: string) => {
    if (groupId === UNASSIGNED_GROUP) return t('contributors.filters.unassigned');
    return teams.find((team) => team.id === groupId)?.name || t('contributors.teams.unknown');
  }, [t, teams]);

  const groups = useMemo(() => {
    const grouped = groupContributorsByTeam(contributors, teams);
    const visibleIds = filterTeamIds.length === 0
      ? Object.keys(grouped)
      : filterTeamIds.filter((id) => grouped[id]);
    return sortGroupIds(visibleIds, getTeamName)
      .map((groupId) => ({ groupId, members: grouped[groupId] || [] }))
      // A team ticked shows even when empty; "All teams" hides empty ones.
      .filter(({ members }) => filterTeamIds.length > 0 || members.length > 0);
  }, [contributors, filterTeamIds, getTeamName, teams]);

  const teamOptions = useMemo<FilterOption[]>(() => [
    ...teams
      .filter((team) => team.is_active)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((team) => ({ id: team.id, name: team.name })),
    { id: UNASSIGNED_GROUP, name: t('contributors.filters.unassigned') },
  ], [t, teams]);
  const employmentTypeOptions = useMemo<FilterOption[]>(() => employmentTypes
    .filter((type) => type.is_active)
    .map((type) => ({ id: type.id, name: employmentTypeLabel(type, catalogLocale, employmentTypes) })),
  [catalogLocale, employmentTypes]);
  // A ticked value the lists no longer hold (a team made inactive) keeps its name when known.
  const chosen = (ids: string[], options: FilterOption[], name: (id: string) => string) => ids.map((id) => (
    options.find((option) => option.id === id) ?? { id, name: name(id) }
  ));

  // People who already have a contributor page stay out of the add dialog.
  const contributorUserIds = useMemo(
    () => new Set((data || []).map((member) => member.user_id)),
    [data],
  );

  const toggleTeam = useCallback((groupId: string) => {
    setCollapsedTeams((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  }, []);

  const handleAdd = useCallback(async () => {
    if (!selectedUserId) return;
    setAdding(true);
    setError(null);
    try {
      const res = await api.post('/portfolio/team-members', { user_id: selectedUserId });
      setAddDialogOpen(false);
      setSelectedUserId(null);
      refetch();
      navigate(`${buildItemPath('contributor', formatItemRef('contributor', res.data.item_number))}/general`);
    } catch (e: any) {
      setError(getApiErrorMessage(e, t, t('contributors.messages.addFailed')));
    } finally {
      setAdding(false);
    }
  }, [navigate, refetch, selectedUserId, t]);

  // Same shape as the requests page: the primary action first, secondary ones
  // as plain text buttons after it.
  const actions = viewAction || canEdit ? (
    <Stack direction="row" spacing={1}>
      {canEdit && (
        <Button variant="action-primary" startIcon={<AddIcon sx={{ fontSize: '14px !important' }} />} onClick={() => setAddDialogOpen(true)}>
          {t('contributors.actions.addContributor')}
        </Button>
      )}
      {viewAction && ('onExport' in viewAction
        ? <ExportFormatButton label={viewAction.label} onExport={viewAction.onExport} />
        : <Button variant="action" onClick={viewAction.run}>{viewAction.label}</Button>)}
    </Stack>
  ) : null;

  return (
    <>
      <PageHeader title={t('contributors.title')} actions={actions} />

      <Box sx={{ p: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '24px', mb: 3 }}>
          <Tabs
            value={view}
            onChange={(_, next) => changeView(next as ViewKey)}
            aria-label={t('contributors.views.label')}
            sx={{ minHeight: 'auto', '& .MuiTabs-indicator': { display: 'none' } }}
          >
            <Tab value="list" label={t('contributors.views.list')} sx={viewTabSx(view === 'list')} />
            <Tab value="matrix" label={t('contributors.views.matrix')} sx={viewTabSx(view === 'matrix')} />
            <Tab value="org" label={t('contributors.views.org')} sx={viewTabSx(view === 'org')} />
          </Tabs>
          {view !== 'org' && (
            <>
              <MultiChoiceField<FilterOption>
                size="small"
                fullWidth={false}
                sx={{ width: 260 }}
                ariaLabel={t('contributors.filters.team')}
                options={teamOptions}
                value={chosen(filterTeamIds, teamOptions, getTeamName)}
                onChange={(next) => setFilterTeamIds(next.map((option) => option.id))}
                getOptionLabel={(option) => option.name}
                getOptionKey={(option) => option.id}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                allLabel={t('contributors.filters.allTeams')}
              />
              <MultiChoiceField<FilterOption>
                size="small"
                fullWidth={false}
                sx={{ width: 260 }}
                ariaLabel={t('contributors.filters.employmentType')}
                options={employmentTypeOptions}
                value={chosen(filterEmploymentTypeIds, employmentTypeOptions, (id) => {
                  const type = employmentTypes.find((item) => item.id === id);
                  return type ? employmentTypeLabel(type, catalogLocale, employmentTypes) : id;
                })}
                onChange={(next) => setFilterEmploymentTypeIds(next.map((option) => option.id))}
                getOptionLabel={(option) => option.name}
                getOptionKey={(option) => option.id}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                allLabel={t('contributors.filters.allEmploymentTypes')}
              />
            </>
          )}
        </Box>

        {!isLoading && (view === 'org' ? (data || []).length === 0 : contributors.length === 0) && (
          <Box sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.tertiary })}>
            {(data || []).length === 0
              ? t('contributors.states.empty')
              : t('contributors.states.noneMatchFilter')}
          </Box>
        )}

        {view === 'matrix' && contributors.length > 0 && (
          <ContributorsSkillsMatrix
            contributors={contributors}
            teams={teams}
            skills={skills}
            filterTeamIds={filterTeamIds}
            filterEmploymentTypeIds={filterEmploymentTypeIds}
            onActionChange={handleActionChange}
          />
        )}

        {view === 'org' && (data || []).length > 0 && (
          <ContributorsOrgChart
            contributors={data || []}
            employmentTypes={employmentTypes}
            onActionChange={handleActionChange}
          />
        )}

        {view === 'list' && (
        <Stack spacing={2.5} sx={{ maxWidth: 900 }}>
          {groups.map(({ groupId, members }) => {
            const isExpanded = !collapsedTeams[groupId];
            return (
              <Box key={groupId}>
                <Box
                  onClick={() => toggleTeam(groupId)}
                  sx={(theme) => ({
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    cursor: 'pointer',
                    userSelect: 'none',
                    pb: '4px',
                    borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
                  })}
                >
                  <IconButton size="small" sx={{ p: '2px', ml: '-4px' }} aria-label={isExpanded ? t('contributors.actions.collapseTeam') : t('contributors.actions.expandTeam')}>
                    {isExpanded ? <ExpandLessIcon sx={{ fontSize: 18 }} /> : <ExpandMoreIcon sx={{ fontSize: 18 }} />}
                  </IconButton>
                  <Box component="span" sx={(theme) => ({ flex: 1, fontSize: 13, fontWeight: 500, color: theme.palette.kanap.text.primary })}>
                    {getTeamName(groupId)}
                  </Box>
                  <Box component="span" sx={(theme) => ({ ...statSx, color: theme.palette.kanap.text.tertiary })}>
                    {members.length}
                  </Box>
                </Box>

                {isExpanded && members.map((contributor) => (
                  <Box
                    key={contributor.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate(contributorPath(contributor))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate(contributorPath(contributor));
                      }
                    }}
                    sx={(theme) => ({
                      display: 'flex',
                      alignItems: 'center',
                      gap: { xs: '12px', sm: '20px' },
                      minHeight: 36,
                      px: '8px',
                      mx: '-8px',
                      borderRadius: '5px',
                      borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
                      cursor: 'pointer',
                      '&:hover, &:focus-visible': { bgcolor: theme.palette.kanap.bg.hover, outline: 'none' },
                    })}
                  >
                    <Box component="span" sx={(theme) => ({ flex: 1, minWidth: 0, fontSize: 13, color: theme.palette.kanap.text.primary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>
                      {contributor.user_display_name || contributor.user_email}
                    </Box>
                    <Box component="span" sx={(theme) => ({ display: { xs: 'none', sm: 'inline' }, fontSize: 12, color: theme.palette.kanap.text.secondary, whiteSpace: 'nowrap', minWidth: 110, textAlign: 'right' })}>
                      {t('contributors.cards.skillCount', { count: contributor.skills?.length || 0 })}
                    </Box>
                    <Box component="span" sx={(theme) => ({ ...statSx, color: theme.palette.kanap.text.secondary, minWidth: { xs: 64, sm: 90 }, textAlign: 'right' })}>
                      {t('contributors.cards.daysPerMonth', { count: formatFigure(Number(contributor.project_availability ?? 5), locale, 1) })}
                    </Box>
                    <Box component="span" sx={(theme) => ({ ...statSx, display: { xs: 'none', sm: 'inline' }, color: theme.palette.kanap.text.tertiary, minWidth: 130, textAlign: 'right' })}>
                      {timeStatsData?.[contributor.id]
                        ? t('contributors.cards.avgDaysPerMonth', { count: formatFigure(timeStatsData[contributor.id].avgProjectDays, locale, 1) })
                        : ''}
                    </Box>
                  </Box>
                ))}
              </Box>
            );
          })}
        </Stack>
        )}
      </Box>

      <KanapDialog
        open={addDialogOpen}
        title={t('contributors.dialog.title')}
        onClose={() => setAddDialogOpen(false)}
        onSave={handleAdd}
        saveLabel={t('common:buttons.add')}
        saveDisabled={!selectedUserId}
        saveLoading={adding}
      >
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          <UserSelect
            label={t('contributors.dialog.selectUser')}
            placeholder={t('contributors.dialog.searchUsers')}
            value={selectedUserId}
            onChange={(id) => setSelectedUserId(id)}
            excludeUserIds={contributorUserIds}
            disabled={adding}
          />
        </Stack>
      </KanapDialog>
    </>
  );
}
