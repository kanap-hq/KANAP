import TextTooltip from './workspace/TextTooltip';
import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Box, Button, IconButton, Stack, Table, TableBody, TableCell,
  TableHead, TableRow, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ClearIcon from '@mui/icons-material/Clear';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../api';
import { useAuth } from '../auth/AuthContext';
import { useLocale } from '../i18n/useLocale';
import { formatShortDate } from '../lib/dateFormat';
import {
  ACTIVE_TASK_STATUSES, TASK_STATUS_COLORS, TASK_STATUS_LABELS, TASK_STATUS_OPTIONS, type TaskStatus,
} from '../pages/tasks/task.constants';
import { getApiErrorMessage } from '../utils/apiErrorMessage';
import { getDotColor } from '../utils/statusColors';
import { StatusDot, useKanapDialogs } from './design';
import { useTheme } from '@mui/material/styles';
import {
  applyEntityTaskListFilters,
  filterEntityTasks,
  parseEntityTaskListFilters,
  PROJECT_LEVEL_PHASE,
  type EntityTaskListFilters,
} from '../pages/tasks/entityTaskList';
import MultiChoiceField from './fields/MultiChoiceField';
import { useHeldChoices } from './fields/useHeldChoices';
import { useEntityTasks, type EntityType } from './entityTasks';

export type { EntityType } from './entityTasks';

type Props = {
  entityType: EntityType;
  entityId: string;
  /** The entity's reference (`CTR-2`): it names the entity in the address of the tasks opened here. */
  entityAddress?: string | null;
  phases?: Array<{ id: string; name: string }>; // Only used for projects
  disabled?: boolean;
  onTasksChange?: () => void;
};

const STATUS_LABELS = TASK_STATUS_LABELS as Record<string, string>;
const STATUS_COLORS = TASK_STATUS_COLORS as Record<string, 'default' | 'warning' | 'info' | 'secondary' | 'success' | 'error'>;

/** A row of the status and phase filters. */
type FilterOption = { id: string; name: string };

/** The head row of the status filter: it ticks (or unticks) the four active statuses at once. */
const ACTIVE_ROW_ID = 'active';
const isActiveRow = (option: FilterOption) => option.id === ACTIVE_ROW_ID;

const PRIORITY_LABELS: Record<string, string> = {
  blocker: 'Blocker',
  high: 'High',
  normal: 'Medium',
  low: 'Low',
  optional: 'Optional',
};

export default function EntityTasksPanel({ entityType, entityId, entityAddress, phases = [], disabled = false, onTasksChange }: Props) {
  const navigate = useNavigate();
  const theme = useTheme();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { t } = useTranslation(['portfolio', 'common', 'errors']);
  const { hasLevel } = useAuth();
  const dialogs = useKanapDialogs();
  const locale = useLocale();
  const isProject = entityType === 'project';
  const canCreateTask = hasLevel('tasks', 'member');
  // Deleting a task is the tasks module's admin action, whatever the host record allows.
  const canDeleteTask = hasLevel('tasks', 'admin');
  const { canRead, tasks, isLoading, refetch, taskPath: buildTaskWorkspacePath, createTask: handleCreateTask } = useEntityTasks(entityType, entityId, entityAddress);

  const listFilters = React.useMemo(
    () => parseEntityTaskListFilters(new URLSearchParams(location.search)),
    [location.search],
  );
  const replaceListFilters = React.useCallback((next: EntityTaskListFilters) => {
    const sp = applyEntityTaskListFilters(new URLSearchParams(location.search), next);
    const qs = sp.toString();
    navigate({ pathname: location.pathname, search: qs ? `?${qs}` : '' }, { replace: true });
  }, [location.pathname, location.search, navigate]);

  const handleDelete = async (taskId: string) => {
    if (!(await dialogs.confirm({
      message: t('portfolio:shared.entityTasksPanel.messages.confirmDelete'),
      confirmLabel: t('common:buttons.delete'),
      intent: 'danger',
    }))) return;
    try {
      await api.delete(`/tasks/bulk`, { data: { ids: [taskId] } });
      await refetch();
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      onTasksChange?.();
    } catch (e: any) {
      await dialogs.alert({
        message: getApiErrorMessage(e, t, t('portfolio:shared.entityTasksPanel.messages.deleteFailed')),
        intent: 'danger',
      });
    }
  };

  const getPhaseLabel = (phaseId: string | null) => {
    if (!phaseId) return t('portfolio:shared.entityTasksPanel.phase.projectLevel');
    const phase = phases.find(p => p.id === phaseId);
    return phase?.name || t('portfolio:shared.entityTasksPanel.phase.unknown');
  };

  const filteredTasks = React.useMemo(
    () => filterEntityTasks(tasks, {
      statuses: listFilters.statuses,
      phases: isProject ? listFilters.phases : [],
    }),
    [isProject, listFilters.phases, listFilters.statuses, tasks],
  );

  const hasActiveFilters = listFilters.statuses.length > 0 || (isProject && listFilters.phases.length > 0);

  const clearFilters = () => {
    replaceListFilters({ statuses: [], phases: [] });
  };

  const activeRow: FilterOption = { id: ACTIVE_ROW_ID, name: t('portfolio:shared.entityTasksPanel.filters.activeNotDone') };
  const statusOptions: FilterOption[] = [
    activeRow,
    ...TASK_STATUS_OPTIONS.map((option) => ({ id: option.value, name: t(`portfolio:statuses.task.${option.value}`) })),
  ];
  const allActiveChosen = ACTIVE_TASK_STATUSES.every((status) => listFilters.statuses.includes(status));
  // While the four active statuses are ticked, the head row stands for them: it is the value the
  // closed field reads, and the four show ticked through it (implied), as a group does its members.
  const isActiveStatus = (id: string) => (ACTIVE_TASK_STATUSES as string[]).includes(id);
  const statusValue: FilterOption[] = [
    ...(allActiveChosen ? [activeRow] : []),
    ...listFilters.statuses
      .filter((status) => !allActiveChosen || !isActiveStatus(status))
      .map((status) => statusOptions.find((option) => option.id === status)!),
  ];
  const changeStatuses = (next: FilterOption[]) => {
    const statuses = next.filter((option) => !isActiveRow(option)).map((option) => option.id as TaskStatus);
    // The head row ticked: the four active statuses, with any other ticked; unticked: they leave.
    const chosen = new Set(next.some(isActiveRow) ? [...statuses, ...ACTIVE_TASK_STATUSES] : statuses);
    replaceListFilters({
      ...listFilters,
      statuses: TASK_STATUS_OPTIONS.map((option) => option.value).filter((status) => chosen.has(status)),
    });
  };

  const phaseOptions = React.useMemo<FilterOption[]>(() => [
    { id: PROJECT_LEVEL_PHASE, name: t('portfolio:shared.entityTasksPanel.filters.projectLevel') },
    ...phases.map((phase) => ({ id: phase.id, name: phase.name })),
  ], [phases, t]);
  const heldPhases = useHeldChoices<FilterOption>({
    options: phaseOptions,
    value: listFilters.phases,
    make: (id, name) => ({ id, name }),
    onChange: (ids) => replaceListFilters({ ...listFilters, phases: ids }),
  });

  const title = filteredTasks.length !== tasks.length
    ? t('portfolio:shared.entityTasksPanel.titleFiltered', { count: filteredTasks.length, total: tasks.length })
    : t('portfolio:shared.entityTasksPanel.title', { count: filteredTasks.length });

  if (!canRead) return null;

  return (
    <Stack spacing={2}>
      <Stack direction="row" alignItems="center" spacing={1}>
        <Typography variant="subtitle1" sx={{ fontWeight: 500 }}>
          {title}
        </Typography>
        {hasActiveFilters && (
          <TextTooltip asChild title={t('portfolio:shared.entityTasksPanel.clearFilters')}>
            <IconButton size="small" onClick={clearFilters} aria-label={t('portfolio:shared.entityTasksPanel.clearFilters')}>
              <ClearIcon fontSize="small" />
            </IconButton>
          </TextTooltip>
        )}
        {!disabled && canCreateTask && (
          <Button startIcon={<AddIcon />} size="small" onClick={() => handleCreateTask()}>
            {t('portfolio:shared.entityTasksPanel.addTask')}
          </Button>
        )}
      </Stack>

      <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap sx={{ alignItems: 'center', pt: 0.5 }}>
        <MultiChoiceField<FilterOption>
          size="small"
          fullWidth={false}
          sx={{ width: 220 }}
          label={t('portfolio:shared.entityTasksPanel.filters.status')}
          InputLabelProps={{ shrink: true }}
          options={statusOptions}
          value={statusValue}
          onChange={changeStatuses}
          getOptionLabel={(option) => option.name}
          getOptionKey={(option) => option.id}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          getOptionFirst={isActiveRow}
          getOptionImplied={(option) => allActiveChosen && isActiveStatus(option.id)}
          allLabel={t('portfolio:shared.entityTasksPanel.filters.allStatuses')}
        />
        {isProject && phases.length > 0 && (
          <MultiChoiceField<FilterOption>
            size="small"
            fullWidth={false}
            sx={{ width: 220 }}
            label={t('portfolio:shared.entityTasksPanel.filters.phase')}
            InputLabelProps={{ shrink: true }}
            {...heldPhases}
            getOptionLabel={(option) => option.name}
            getOptionKey={(option) => option.id}
            allLabel={t('portfolio:shared.entityTasksPanel.filters.allPhases')}
          />
        )}
      </Stack>

      {isLoading && <Typography color="text.secondary">{t('portfolio:shared.entityTasksPanel.states.loading')}</Typography>}

      {!isLoading && tasks.length === 0 && (
        <Typography color="text.secondary">{t('portfolio:shared.entityTasksPanel.states.empty')}</Typography>
      )}

      {!isLoading && tasks.length > 0 && filteredTasks.length === 0 && (
        <Typography color="text.secondary">{t('portfolio:shared.entityTasksPanel.states.noMatches')}</Typography>
      )}

      {filteredTasks.length > 0 && (
        <Table size="small" sx={{ '& .MuiTableCell-root': { whiteSpace: 'nowrap' } }}>
          <TableHead>
            <TableRow>
              <TableCell>{t('portfolio:shared.entityTasksPanel.table.title')}</TableCell>
              <TableCell>{t('portfolio:shared.entityTasksPanel.table.status')}</TableCell>
              <TableCell>{t('portfolio:shared.entityTasksPanel.table.priority')}</TableCell>
              {isProject && <TableCell>{t('portfolio:shared.entityTasksPanel.table.phase')}</TableCell>}
              <TableCell>{t('portfolio:shared.entityTasksPanel.table.dueDate')}</TableCell>
              <TableCell align="right">{t('portfolio:shared.entityTasksPanel.table.actions')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filteredTasks.map((task) => (
              <TableRow key={task.id} hover>
                <TableCell>
                  <TextTooltip asChild title={task.title}>
                    <Typography
                      variant="body2"
                      component="a"
                      noWrap
                      onClick={() => navigate(buildTaskWorkspacePath(task))}
                      sx={{
                        display: 'block',
                        maxWidth: 360,
                        cursor: 'pointer',
                        color: 'text.primary',
                        textDecoration: 'none',
                        '&:hover': { textDecoration: 'underline' },
                      }}
                    >
                      {task.title}
                    </Typography>
                  </TextTooltip>
                </TableCell>
                <TableCell>
                  {(() => {
                    const colorKey = STATUS_COLORS[task.status] || 'default';
                    return (
                      <Box component="span" sx={(theme) => ({
                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                        fontSize: '0.8125rem', fontWeight: 500,
                        color: getDotColor(colorKey, theme.palette.mode),
                      })}>
                        <StatusDot color={getDotColor(colorKey, theme.palette.mode)} />
                        {t(`portfolio:statuses.task.${task.status}`, { defaultValue: STATUS_LABELS[task.status] || task.status })}
                      </Box>
                    );
                  })()}
                </TableCell>
                <TableCell>
                  <Typography variant="body2" color="text.secondary">
                    {t(`portfolio:priority.${task.priority_level}`, { defaultValue: PRIORITY_LABELS[task.priority_level] || task.priority_level })}
                  </Typography>
                </TableCell>
                {isProject && (
                  <TableCell>
                    <TextTooltip asChild title={getPhaseLabel(task.phase_id)}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        noWrap
                        sx={{ display: 'block', maxWidth: 260 }}
                      >
                        {getPhaseLabel(task.phase_id)}
                      </Typography>
                    </TextTooltip>
                  </TableCell>
                )}
                <TableCell>
                  {formatShortDate(task.due_date, locale, { empty: '' })}
                </TableCell>
                <TableCell align="right">
                  <TextTooltip asChild title={t('portfolio:shared.entityTasksPanel.actions.openTask')}>
                    <IconButton
                      size="small"
                      aria-label={t('portfolio:shared.entityTasksPanel.actions.openTask')}
                      onClick={() => navigate(buildTaskWorkspacePath(task))}
                    >
                      <OpenInNewIcon fontSize="small" />
                    </IconButton>
                  </TextTooltip>
                  {!disabled && canDeleteTask && (
                    <TextTooltip asChild title={t('portfolio:shared.entityTasksPanel.actions.deleteTask')}>
                      <IconButton
                        size="small"
                        aria-label={t('portfolio:shared.entityTasksPanel.actions.deleteTask')}
                        onClick={() => handleDelete(task.id)}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </TextTooltip>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Stack>
  );
}
