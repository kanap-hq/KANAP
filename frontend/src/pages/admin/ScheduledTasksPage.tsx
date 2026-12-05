import React, { useState } from 'react';
import {
  Box,
  IconButton,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
  Pagination,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { getDotColor } from '../../utils/statusColors';
import { KanapDialog, StatusDot as StatusDotCircle } from '../../components/design';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import HistoryIcon from '@mui/icons-material/History';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNotify } from '../../components/notify/NotifyProvider';
import { useTranslation } from 'react-i18next';
import { SettingsPage, useRequestedValues, useSettingsAutosave } from '../../components/settings';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import { autosaveErrorMessage, isTransientSaveFailure } from '../../hooks/useAutosave';
import { useLocale } from '../../i18n/useLocale';
import {
  fetchScheduledTasks,
  updateScheduledTask,
  triggerTask,
  fetchTaskRuns,
  type ScheduledTask,
  type ScheduledTaskRun,
} from '../../services/adminScheduledTasks';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';

// Human-readable cron descriptions for common patterns
const CRON_LABELS: Record<string, string> = {
  '0 * * * *': 'scheduledTasks.cronLabels.everyHour',
  '*/5 * * * *': 'scheduledTasks.cronLabels.everyFiveMinutes',
  '*/15 * * * *': 'scheduledTasks.cronLabels.everyFifteenMinutes',
  '*/30 * * * *': 'scheduledTasks.cronLabels.everyThirtyMinutes',
  '0 0 * * *': 'scheduledTasks.cronLabels.dailyMidnight',
  '0 3 * * *': 'scheduledTasks.cronLabels.daily3am',
  '0 8 * * *': 'scheduledTasks.cronLabels.daily8am',
  '0 4 * * 0': 'scheduledTasks.cronLabels.sundays4am',
  '0 0 * * 0': 'scheduledTasks.cronLabels.sundaysMidnight',
  '0 0 1 * *': 'scheduledTasks.cronLabels.firstOfMonthMidnight',
};

function humanCron(expr: string, t: (key: string) => string): string {
  const labelKey = CRON_LABELS[expr];
  return labelKey ? t(labelKey) : expr;
}

function StatusDot({ status, t, mode }: { status: string | null; t: (key: string, options?: Record<string, unknown>) => string; mode: 'light' | 'dark' }) {
  const colorKey = !status ? 'default' : status === 'success' ? 'success' : status === 'failure' ? 'error' : status === 'running' ? 'info' : 'default';
  const label = !status ? t('scheduledTasks.statuses.neverRun') : status === 'success' ? t('scheduledTasks.statuses.success') : status === 'failure' ? t('scheduledTasks.statuses.failure') : status === 'running' ? t('scheduledTasks.statuses.running') : status;
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
      <StatusDotCircle color={getDotColor(colorKey, mode)} />
      <Typography variant="body2" sx={{ color: getDotColor(colorKey, mode), fontWeight: 500, fontSize: '0.8125rem', whiteSpace: 'nowrap' }}>{label}</Typography>
    </Box>
  );
}

function formatDuration(ms: number | null): string {
  if (ms == null) return '-';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60_000).toFixed(1)}m`;
}

function formatDate(locale: string, iso: string | null): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString(locale);
}

const TASKS_QUERY_KEY = ['scheduled-tasks'] as const;
const RUNS_PER_PAGE = 20;
const errorLineSx = { fontSize: 12, color: 'kanap.danger', mt: 0.25 } as const;
const quietLineSx = { fontSize: 12, color: 'kanap.text.tertiary', mt: 0.25 } as const;
/**
 * Fixed column widths: a refusal wraps in its cell and the columns never move (the name takes the rest).
 * The rows have different heights, so a visible line (`kanap.border.default`) separates them.
 */
// The status column holds its longest label on one line ("Nunca ejecutada", "Fehlgeschlagen").
const COLUMN_WIDTHS = [undefined, 170, 90, 170, 160, 84] as const;

/** Removes the change kept for `name` once the server answered it, unless another one replaced it since. */
function settle<T>(set: React.Dispatch<React.SetStateAction<Record<string, T>>>, name: string, value: T) {
  set((current) => {
    if (!(name in current) || current[name] !== value) return current;
    const { [name]: _answered, ...rest } = current;
    return rest;
  });
}

/**
 * Administration > Installation > Scheduled tasks: the background jobs of the installation. A
 * task's switch and its schedule save themselves; a value the server refuses shows its reason under
 * the field and the stored value comes back. Its route opens to the person who runs the
 * installation only (`isInstallationOperator`, `ProtectedRoute`).
 */
export default function ScheduledTasksPage() {
  const { t } = useTranslation(['admin', 'common']);
  const locale = useLocale();
  const { mode } = useTheme().palette;
  const queryClient = useQueryClient();
  const notify = useNotify();
  const autosave = useSettingsAutosave();
  const requested = useRequestedValues();
  const idBase = React.useId();
  // What the person changed and the server has not answered yet, by task: shown in place of the stored value.
  const [schedules, setSchedules] = useState<Record<string, string>>({});
  const [switches, setSwitches] = useState<Record<string, boolean>>({});
  const [historyTask, setHistoryTask] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [runsPage, setRunsPage] = useState(1);
  const [runError, setRunError] = useState<string | null>(null);

  const tasksQuery = useQuery({ queryKey: TASKS_QUERY_KEY, queryFn: fetchScheduledTasks, refetchInterval: 15_000 });

  const runsQuery = useQuery({
    queryKey: ['scheduled-task-runs', historyTask, runsPage],
    queryFn: () => fetchTaskRuns(historyTask!, runsPage, RUNS_PER_PAGE),
    enabled: !!historyTask,
  });

  const triggerMutation = useMutation({
    mutationFn: (name: string) => triggerTask(name),
    onSuccess: (_, name) => {
      setRunError(null);
      notify({ message: t('scheduledTasks.messages.taskTriggered', { name }) });
      queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    },
    onError: (err: unknown, name) => setRunError(getApiErrorMessage(err, t, t('scheduledTasks.messages.runFailed', { name }))),
  });

  /** The task as the server stored it, in place of the one on screen. */
  const stored = (saved: ScheduledTask) => {
    queryClient.setQueryData<ScheduledTask[]>(TASKS_QUERY_KEY, (tasks) => tasks?.map((task) => (task.name === saved.name ? saved : task)));
  };

  const onSwitch = (task: ScheduledTask, enabled: boolean) => {
    const name = task.name;
    setSwitches((current) => ({ ...current, [name]: enabled }));
    autosave.choose(`enabled.${name}`, async () => {
      try {
        stored(await updateScheduledTask(name, { enabled }));
        settle(setSwitches, name, enabled);
      } catch (failure) {
        // Refused: the switch shows the stored state again. A busy server keeps the choice, sent again.
        if (!isTransientSaveFailure(failure)) settle(setSwitches, name, enabled);
        throw failure;
      }
    });
  };

  const onSchedule = (task: ScheduledTask, text: string) => {
    const name = task.name;
    const field = `schedule.${name}`;
    setSchedules((current) => ({ ...current, [name]: text }));
    const expression = text.trim();
    // An empty schedule is not sent; nor is the one the server holds or was last asked for.
    autosave.type(field, !expression || expression === requested.held(field, task.cron_expression)
      ? null
      : async () => {
        try {
          stored(await requested.send(field, expression, () => updateScheduledTask(name, { cron_expression: expression })));
          settle(setSchedules, name, text);
        } catch (failure) {
          // Refused: the stored schedule shows again, its reason under it, unless something else was typed since.
          if (!isTransientSaveFailure(failure)) settle(setSchedules, name, text);
          throw failure;
        }
      });
  };

  const refusal = (field: string, fallback: string) => {
    const failure = autosave.errorOf(field);
    return failure ? getApiErrorMessage(failure, t, fallback) : null;
  };
  // A save the busy server put off, kept once its retries are spent: it goes with the next change.
  const keptError = autosave.error ? autosaveErrorMessage(autosave.error, t, t('scheduledTasks.messages.saveFailed')) : null;

  const tasks = tasksQuery.data ?? [];
  const openHistory = (name: string) => {
    setHistoryTask(name);
    setRunsPage(1);
    setHistoryOpen(true);
  };

  return (
    <SettingsPage
      title={t('scheduledTasks.title')}
      status={autosave.status}
      history={<SettingsHistoryButton pageId="ops.scheduled-tasks" />}
      loading={tasksQuery.isLoading}
      error={tasksQuery.isError ? t('scheduledTasks.messages.loadFailed') : undefined}
    >
      {runError && <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger', mb: 1 }}>{runError}</Typography>}
      <Box sx={{ overflowX: 'auto', mt: 1 }}>
        <Table size="small" sx={{ tableLayout: 'fixed', minWidth: 840, '& td, & th': { borderColor: 'kanap.border.default' } }}>
          <colgroup>
            {COLUMN_WIDTHS.map((width, index) => <col key={index} style={width ? { width } : undefined} />)}
          </colgroup>
          <TableHead>
            <TableRow>
              <TableCell>{t('scheduledTasks.columns.name')}</TableCell>
              <TableCell>{t('scheduledTasks.columns.schedule')}</TableCell>
              <TableCell>{t('scheduledTasks.columns.enabled')}</TableCell>
              <TableCell>{t('scheduledTasks.columns.lastRun')}</TableCell>
              <TableCell>{t('scheduledTasks.columns.status')}</TableCell>
              <TableCell align="right">{t('scheduledTasks.columns.actions')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {tasks.map((task: ScheduledTask, index) => {
              const schedule = schedules[task.name] ?? task.cron_expression;
              const enabled = switches[task.name] ?? task.enabled;
              const scheduleError = !schedule.trim()
                ? t('scheduledTasks.messages.scheduleRequired')
                : refusal(`schedule.${task.name}`, t('scheduledTasks.messages.invalidCronExpression'));
              const switchError = refusal(`enabled.${task.name}`, t('scheduledTasks.messages.saveFailed'));
              const scheduleErrorId = `${idBase}-schedule-${index}`;
              const switchErrorId = `${idBase}-enabled-${index}`;
              const human = humanCron(schedule.trim(), t);
              // The server names the task; its description is in the person's language, by that name.
              const description = t(`scheduledTasks.descriptions.${task.name}`, { defaultValue: '' });
              return (
                <TableRow key={task.name}>
                  <TableCell sx={{ verticalAlign: 'top' }}>
                    <Typography variant="body2" fontWeight={500} sx={{ overflowWrap: 'anywhere' }}>{task.name}</Typography>
                    {description && (
                      <Typography sx={{ fontSize: 12, color: 'kanap.text.secondary', mt: 0.25 }}>{description}</Typography>
                    )}
                    {/* The switch's column is narrow: its refusal reads here, in the widest cell of the row. */}
                    {switchError && <Typography id={switchErrorId} role="alert" sx={errorLineSx}>{switchError}</Typography>}
                  </TableCell>
                  <TableCell sx={{ verticalAlign: 'top' }}>
                    <TextField
                      variant="standard"
                      size="small"
                      fullWidth
                      value={schedule}
                      onChange={(e) => onSchedule(task, e.target.value)}
                      onBlur={() => autosave.commit()}
                      onKeyDown={(e) => { if (e.key === 'Enter') autosave.commit(); }}
                      error={!!scheduleError}
                      inputProps={{
                        'aria-label': t('scheduledTasks.scheduleOf', { name: task.name }),
                        'aria-describedby': scheduleError ? scheduleErrorId : undefined,
                        spellCheck: false,
                      }}
                    />
                    {scheduleError ? (
                      <Typography id={scheduleErrorId} sx={errorLineSx}>{scheduleError}</Typography>
                    ) : human !== schedule.trim() ? (
                      <Typography sx={quietLineSx}>{human}</Typography>
                    ) : null}
                  </TableCell>
                  <TableCell sx={{ verticalAlign: 'top' }}>
                    <Switch
                      checked={enabled}
                      size="small"
                      onChange={(e) => onSwitch(task, e.target.checked)}
                      inputProps={{
                        'aria-label': t('scheduledTasks.enabledOf', { name: task.name }),
                        ...(switchError ? { 'aria-describedby': switchErrorId, 'aria-invalid': true } : {}),
                      }}
                    />
                  </TableCell>
                  <TableCell sx={{ verticalAlign: 'top' }}>
                    <Typography variant="body2">{formatDate(locale, task.last_run_at)}</Typography>
                    {task.last_duration_ms != null && (
                      <Typography sx={quietLineSx}>{formatDuration(task.last_duration_ms)}</Typography>
                    )}
                  </TableCell>
                  <TableCell sx={{ verticalAlign: 'top' }}><StatusDot status={task.last_status} t={t} mode={mode} /></TableCell>
                  <TableCell align="right" sx={{ verticalAlign: 'top' }}>
                    <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                      <Tooltip title={t('scheduledTasks.actions.runNow')}>
                        <span>
                          <IconButton
                            size="small"
                            aria-label={t('scheduledTasks.actions.runNowOf', { name: task.name })}
                            onClick={() => triggerMutation.mutate(task.name)}
                            disabled={triggerMutation.isPending}
                          >
                            <PlayArrowIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                      <Tooltip title={t('scheduledTasks.actions.viewHistory')}>
                        <IconButton
                          size="small"
                          aria-label={t('scheduledTasks.actions.viewHistoryOf', { name: task.name })}
                          onClick={() => openHistory(task.name)}
                        >
                          <HistoryIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  </TableCell>
                </TableRow>
              );
            })}
            {tasks.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMN_WIDTHS.length}>
                  <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary', py: 1 }}>{t('scheduledTasks.empty')}</Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Box>
      {keptError && <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger', mt: 1.5 }}>{keptError}</Typography>}

      <KanapDialog
        open={historyOpen}
        title={t('scheduledTasks.runHistory.title', { name: historyTask ?? '' })}
        onClose={() => setHistoryOpen(false)}
        onExited={() => setHistoryTask(null)}
        onSave={() => undefined}
        showSave={false}
        cancelLabel={t('common:buttons.close')}
        sx={{ maxWidth: 720 }}
      >
          {runsQuery.isLoading ? (
            <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t('common:status.loading')}</Typography>
          ) : runsQuery.isError ? (
            <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>{t('scheduledTasks.messages.loadRunsFailed')}</Typography>
          ) : (
            <>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('scheduledTasks.runHistory.columns.started')}</TableCell>
                    <TableCell>{t('scheduledTasks.runHistory.columns.status')}</TableCell>
                    <TableCell>{t('scheduledTasks.runHistory.columns.duration')}</TableCell>
                    <TableCell>{t('scheduledTasks.runHistory.columns.details')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(runsQuery.data?.runs ?? []).map((run: ScheduledTaskRun) => (
                    <TableRow key={run.id}>
                      <TableCell><Typography variant="body2">{formatDate(locale, run.started_at)}</Typography></TableCell>
                      <TableCell><StatusDot status={run.status} t={t} mode={mode} /></TableCell>
                      <TableCell><Typography variant="body2">{formatDuration(run.duration_ms)}</Typography></TableCell>
                      <TableCell>
                        {run.error ? (
                          <Typography variant="body2" color="error.main" sx={{ maxWidth: 250, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {run.error}
                          </Typography>
                        ) : run.summary ? (
                          <Stack spacing={0.25}>
                            {Object.entries(run.summary).map(([k, v]) => (
                              <Typography key={k} variant="caption" color="text.secondary">
                                {k}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                              </Typography>
                            ))}
                          </Stack>
                        ) : (
                          <Typography variant="body2" color="text.secondary">{t('scheduledTasks.shared.empty')}</Typography>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {(runsQuery.data?.runs ?? []).length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} align="center">
                        <Typography color="text.secondary" py={2}>{t('scheduledTasks.runHistory.empty')}</Typography>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
              {(runsQuery.data?.total ?? 0) > RUNS_PER_PAGE && (
                <Box display="flex" justifyContent="center" mt={2}>
                  <Pagination
                    count={Math.ceil((runsQuery.data?.total ?? 0) / RUNS_PER_PAGE)}
                    page={runsPage}
                    onChange={(_, p) => setRunsPage(p)}
                    size="small"
                  />
                </Box>
              )}
            </>
          )}
      </KanapDialog>
    </SettingsPage>
  );
}
