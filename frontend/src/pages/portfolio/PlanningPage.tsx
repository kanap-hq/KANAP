import TextTooltip from '../../components/workspace/TextTooltip';
import { useState, useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Box,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Stack,
  CircularProgress,
  Alert,
  SelectChangeEvent,
  ButtonGroup,
  Button,
  Typography,
  FormControlLabel,
  Switch,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import TodayIcon from '@mui/icons-material/Today';
import PageHeader from '../../components/PageHeader';
import LightModeIsland from '../../components/LightModeIsland';
import api from '../../api';
import MultiChoiceField from '../../components/fields/MultiChoiceField';
import { useHeldChoices } from '../../components/fields/useHeldChoices';
import { useAuth } from '../../auth/AuthContext';
import { PortfolioGantt } from './components/PortfolioGantt';
import RoadmapGenerator from './components/RoadmapGenerator';
import RoadmapView from './components/roadmap-board/RoadmapView';
import { moduleRightLabel, rightLevelLabel } from '../../utils/permissionLabels';
import { useTranslation } from 'react-i18next';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { useLocale } from '../../i18n/useLocale';
import { STEP_LINE_HEIGHT } from '../../components/onboarding/stepLineHeight';

interface TimelineData {
  projects: Array<{
    id: string;
    name: string;
    status: string;
    category_id: string | null;
    planned_start: string | null;
    planned_end: string | null;
    execution_progress: number;
  }>;
  dependencies: Array<{
    id: string;
    project_id: string;
    depends_on_project_id: string;
    dependency_type: string;
  }>;
  milestones: Array<{
    id: string;
    project_id: string;
    name: string;
    target_date: string;
    status: string;
    project_name: string;
  }>;
  viewStart: string;
}

interface Category {
  id: string;
  name: string;
}

// Helper to format the current view period
const formatViewPeriod = (monthOffset: number, months: number, locale: string): string => {
  const now = new Date();
  const pastMonths = Math.max(0, Math.round(months * 0.25));
  const start = new Date(now);
  start.setMonth(start.getMonth() + monthOffset - pastMonths);
  start.setDate(1);
  const end = new Date(start);
  end.setMonth(end.getMonth() + months);
  end.setDate(0);

  const startStr = start.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
  const endStr = end.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
  return `${startStr} - ${endStr}`;
};

type PlanningView = 'board' | 'timeline' | 'generator';

/**
 * The planning page: three views read from `?view=`, the roadmap by default, the timeline, and
 * the previous generator. The page needs the projects in read before any request (the routes of
 * the roadmap and of the timeline do); the previous generator, whose route needs only the
 * portfolio reports, is offered with both (product choice: no view without the projects).
 */
export default function PlanningPage() {
  const { t } = useTranslation(['portfolio', 'errors', 'admin']);
  const { hasLevel } = useAuth();
  const canEditProjectDates = hasLevel('portfolio_projects', 'contributor');
  const canReadProjects = hasLevel('portfolio_projects', 'reader');
  const views: PlanningView[] = canReadProjects
    ? ['board', 'timeline', ...(hasLevel('portfolio_reports', 'reader') ? ['generator' as const] : [])]
    : [];
  const [searchParams, setSearchParams] = useSearchParams();
  const asked = searchParams.get('view');
  const planningView: PlanningView | null = canReadProjects ? (views.find((v) => v === asked) ?? 'board') : null;
  // A switch is a step of the history (Back returns to the previous view); a view the page
  // does not serve is replaced in the address by the one it serves.
  const setPlanningView = useCallback((view: PlanningView, replace = false) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('view', view);
      // A record asked by the address is selected once, on arrival: another view forgets it.
      next.delete('project');
      next.delete('contributor');
      next.delete('request');
      return next;
    }, { replace });
  }, [setSearchParams]);
  useEffect(() => {
    if (asked != null && planningView != null && asked !== planningView) setPlanningView(planningView, true);
  }, [asked, planningView, setPlanningView]);
  const locale = useLocale();
  const [months, setMonths] = useState(3);
  const [monthOffset, setMonthOffset] = useState(0); // Offset from current month
  // The categories ticked; none: every category.
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [status, setStatus] = useState<string[]>(['planned', 'in_progress', 'in_testing']);
  const [showMilestones, setShowMilestones] = useState(true);

  const statusOptions = [
    { value: 'waiting_list', label: t('statuses.project.waiting_list') },
    { value: 'planned', label: t('statuses.project.planned') },
    { value: 'in_progress', label: t('statuses.project.in_progress') },
    { value: 'in_testing', label: t('statuses.project.in_testing') },
    { value: 'on_hold', label: t('statuses.project.on_hold') },
    { value: 'done', label: t('statuses.project.done') },
  ];

  const monthOptions = [
    { value: 1, label: t('planning.timeRanges.oneMonth') },
    { value: 3, label: t('planning.timeRanges.threeMonths') },
    { value: 6, label: t('planning.timeRanges.sixMonths') },
    { value: 12, label: t('planning.timeRanges.oneYear') },
  ];

  // Fetch timeline data
  const { data: timelineData, isLoading, error } = useQuery({
    queryKey: ['portfolio-timeline', months, categoryIds, status],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.append('months', String(months));
      if (categoryIds.length > 0) params.append('category', categoryIds.join(','));
      status.forEach(s => params.append('status', s));

      const res = await api.get(`/portfolio/projects/planning/timeline?${params.toString()}`);
      return res.data as TimelineData;
    },
    enabled: planningView === 'timeline',
  });

  // Fetch categories for filter - correct endpoint path
  const { data: categories, isError: categoriesFailed } = useQuery({
    queryKey: ['portfolio-categories'],
    queryFn: async () => {
      const res = await api.get('/portfolio/classification/categories');
      return (res.data || []) as Category[];
    },
    enabled: planningView === 'timeline',
  });

  // Dates written from the timeline or the previous generator: both views that read them are
  // stale. An invalidation refetches only a query in use (never the timeline from another view);
  // the roadmap reloads when its view opens again.
  const queryClient = useQueryClient();
  const handleRefetch = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['portfolio-timeline'] });
    void queryClient.invalidateQueries({ queryKey: ['portfolio', 'planning', 'roadmap'] });
  }, [queryClient]);

  const loadErrorMessage = error
    ? getApiErrorMessage(error, t, t('planning.messages.loadFailed'))
    : null;

  const handleMonthsChange = (e: SelectChangeEvent<number>) => {
    setMonths(Number(e.target.value));
  };

  const heldCategories = useHeldChoices<Category>({
    options: categories,
    value: categoryIds,
    make: (id, name) => ({ id, name }),
    onChange: setCategoryIds,
    failed: categoriesFailed,
  });

  return (
    // The roadmap fills the page's height: its content and its properties panel are two columns.
    <Box sx={planningView === 'board' ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } : undefined}>
      <PageHeader title={t('planning.title')} />

      {!canReadProjects && (
        <Box role="alert" sx={(theme) => ({ px: 3, fontSize: 13, color: theme.palette.kanap.text.secondary })}>
          {t('errors:MODULE_RIGHT_REQUIRED', {
            resource: moduleRightLabel(t, 'portfolio_projects'),
            level: rightLevelLabel(t, 'reader', 'portfolio_projects'),
          })}
        </Box>
      )}

      {planningView && (
        <Stack direction="row" spacing={2} sx={{ px: 3, pb: 2 }}>
          <ToggleButtonGroup
            size="small"
            value={planningView}
            exclusive
            onChange={(_, value: PlanningView | null) => {
              if (value) setPlanningView(value);
            }}
          >
            <ToggleButton value="board">{t('planning.board.title')}</ToggleButton>
            <ToggleButton value="timeline">{t('planning.views.timeline')}</ToggleButton>
            {views.includes('generator') && <ToggleButton value="generator">{t('planning.views.generator')}</ToggleButton>}
          </ToggleButtonGroup>
        </Stack>
      )}

      {planningView === 'board' && <RoadmapView />}

      {planningView === 'timeline' && (
        <>
          {/* Filters and Navigation */}
          <Stack
            direction="row"
            spacing={2}
            sx={{ px: 3, pb: 2 }}
            alignItems="center"
            flexWrap="wrap"
            useFlexGap
          >
            {/* Time Navigation */}
            <ButtonGroup size="small" variant="outlined">
              <TextTooltip asChild title={t('planning.navigation.backOneMonth')}>
                <Button onClick={() => setMonthOffset(o => o - 1)} aria-label={t('planning.navigation.backOneMonth')}>
                  <ChevronLeftIcon fontSize="small" />
                </Button>
              </TextTooltip>
              <TextTooltip asChild title={t('planning.navigation.today')}>
                <Button
                  onClick={() => setMonthOffset(0)}
                  disabled={monthOffset === 0}
                  aria-label={t('planning.navigation.today')}
                >
                  <TodayIcon fontSize="small" />
                </Button>
              </TextTooltip>
              <TextTooltip asChild title={t('planning.navigation.forwardOneMonth')}>
                <Button onClick={() => setMonthOffset(o => o + 1)} aria-label={t('planning.navigation.forwardOneMonth')}>
                  <ChevronRightIcon fontSize="small" />
                </Button>
              </TextTooltip>
            </ButtonGroup>

            <Typography variant="body2" sx={{ color: 'text.secondary', minWidth: 140 }}>
              {formatViewPeriod(monthOffset, months, locale)}
            </Typography>

            <FormControl size="small" sx={{ minWidth: 120 }}>
              <InputLabel>{t('planning.filters.timeRange')}</InputLabel>
              <Select
                value={months}
                label={t('planning.filters.timeRange')}
                onChange={handleMonthsChange}
              >
                {monthOptions.map(opt => (
                  <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
                ))}
              </Select>
            </FormControl>

            <MultiChoiceField<Category>
              size="small"
              fullWidth={false}
              sx={{ width: 200 }}
              label={t('planning.filters.category')}
              InputLabelProps={{ shrink: true }}
              {...heldCategories}
              getOptionLabel={(option) => option.name}
              getOptionKey={(option) => option.id}
              allLabel={t('planning.filters.allCategories')}
            />

            <MultiChoiceField
              size="small"
              fullWidth={false}
              sx={{ width: 200 }}
              label={t('planning.filters.status')}
              InputLabelProps={{ shrink: true }}
              options={statusOptions}
              value={status.map((value) => statusOptions.find((option) => option.value === value) ?? { value, label: value })}
              onChange={(next) => setStatus(next.map((option) => option.value))}
              getOptionLabel={(option) => option.label}
              getOptionKey={(option) => option.value}
              isOptionEqualToValue={(a, b) => a.value === b.value}
            />

            <FormControlLabel
              control={
                <Switch
                  checked={showMilestones}
                  onChange={(e) => setShowMilestones(e.target.checked)}
                  size="small"
                />
              }
              label={t('planning.filters.milestones')}
              sx={{ ml: 1 }}
            />
          </Stack>

          {/* Content */}
          <Box sx={{ px: 3 }}>
            {isLoading && (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
                <CircularProgress />
              </Box>
            )}

            {loadErrorMessage && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {loadErrorMessage}
              </Alert>
            )}

            {!isLoading && !error && timelineData && (
              <LightModeIsland sx={{ height: `calc(100vh - 320px - ${STEP_LINE_HEIGHT})`, minHeight: 320, overflow: 'hidden' }}>
                <PortfolioGantt
                  projects={timelineData.projects ?? []}
                  dependencies={timelineData.dependencies ?? []}
                  milestones={showMilestones ? (timelineData.milestones ?? []) : []}
                  onUpdate={handleRefetch}
                  months={months}
                  monthOffset={monthOffset}
                  readOnly={!canEditProjectDates}
                />
              </LightModeIsland>
            )}
          </Box>
        </>
      )}

      {planningView === 'generator' && (
        <Box sx={{ px: 3, pb: 2 }}>
          <RoadmapGenerator onApplied={handleRefetch} />
        </Box>
      )}
    </Box>
  );
}
