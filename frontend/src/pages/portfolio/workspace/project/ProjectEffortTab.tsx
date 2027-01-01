import TextTooltip from '../../../../components/workspace/TextTooltip';
import React from 'react';
import type { TFunction } from 'i18next';
import {
  Box,
  IconButton,
  MenuItem,
  Select,
  Slider,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import { buildItemPath, itemAddress } from '../../../../utils/item-ref';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import { useLocale } from '../../../../i18n/useLocale';
import { formatShortDate } from '../../../../lib/dateFormat';
import { formatFigure, formatLocaleFigure } from '../../figures';
import EffortAllocationDialog, { type EligibleUser } from '../../components/EffortAllocationDialog';
import { type AllocationUser, type EffortAllocationData } from '../../components/EffortAllocationTable';
import LogTimeDialog, { type TimeEntryData } from '../../components/LogTimeDialog';
import { PropertyRow, useKanapDialogs } from '../../../../components/design';
import { drawerMenuItemSx, drawerSelectSx } from '../../../../theme/formSx';
import { effortTabSx } from './effortTabSx';

type ProjectEffortTabProps = {
  businessAllocationData?: EffortAllocationData | null;
  canContributeToProject: boolean;
  canManage: boolean;
  canProjectAdmin: boolean;
  form: any;
  itAllocationData?: EffortAllocationData | null;
  onError: (message: string) => void;
  onRefetch: () => Promise<unknown>;
  onRefetchBusinessAlloc: () => Promise<unknown>;
  onRefetchItAlloc: () => Promise<unknown>;
  onUpdate: (patch: any) => void;
  profileId?: string | null;
  projectId: string;
  taskTimeEntries: any[];
  taskTimeSummary?: { it_hours: number; business_hours: number; total_hours: number };
};

const SCHEDULING_MODES = ['collaborative', 'independent'] as const;

function getEffortVariance(estimated: number | null, baseline: number | null): number | null {
  if (estimated == null || baseline == null) return null;
  return estimated - baseline;
}

function formatEffortVariance(t: TFunction, diff: number | null, locale: string) {
  if (diff == null) return null;
  if (diff === 0) return t('workspace.project.effort.values.onTrack');
  const count = formatFigure(Math.abs(diff), locale, 1);
  if (diff > 0) return t('workspace.project.effort.values.mdHigher', { count });
  return t('workspace.project.effort.values.mdLower', { count });
}

const overviewSliderSx: SxProps<Theme> = (theme) => ({
  width: 200,
  height: 4,
  p: '0 !important',
  '& .MuiSlider-rail': { bgcolor: theme.palette.kanap.sliderTrack, opacity: 1 },
  '& .MuiSlider-track': { bgcolor: theme.palette.kanap.teal },
  '& .MuiSlider-thumb': { width: 10, height: 10, bgcolor: theme.palette.kanap.teal },
});

type AllocationBlockProps = {
  canManage: boolean;
  data: EffortAllocationData | null;
  estimatedEffort: number;
  estimatedEffortValue: string;
  label: string;
  onCommitEstimatedEffort: (value: string) => void;
  locale: string;
  onEdit: () => void;
  onReset: () => void;
  t: TFunction;
};

function AllocationBlock({
  canManage,
  data,
  estimatedEffort,
  estimatedEffortValue,
  label,
  locale,
  onCommitEstimatedEffort,
  onEdit,
  onReset,
  t,
}: AllocationBlockProps) {
  const [inputValue, setInputValue] = React.useState(estimatedEffortValue);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const allocations = data?.allocations ?? [];
  const mode = data?.mode ?? 'auto';
  const hasOrphans = allocations.some((allocation) => allocation.is_orphaned);

  React.useEffect(() => {
    setInputValue(estimatedEffortValue);
  }, [estimatedEffortValue]);

  const handleCommitEstimatedEffort = React.useCallback(() => {
    const trimmedValue = inputValue.trim();
    if (trimmedValue === '') {
      if (estimatedEffortValue !== '') {
        onCommitEstimatedEffort(trimmedValue);
      }
      return;
    }

    const next = Number(trimmedValue);
    if (!Number.isFinite(next) || next < 0) {
      setInputValue(estimatedEffortValue);
      return;
    }

    const current = estimatedEffortValue === '' ? null : Number(estimatedEffortValue);
    if (current !== next) {
      onCommitEstimatedEffort(trimmedValue);
    }
  }, [estimatedEffortValue, inputValue, onCommitEstimatedEffort]);

  return (
    <Box className="kanap-alloc-block">
      <Box className="kanap-alloc-head">
        <Box component="span" className="kanap-alloc-title">{label}</Box>
        <Box component="span" className="kanap-alloc-total">
          <input
            ref={inputRef}
            className="kanap-alloc-effort-input"
            type="number"
            min={0}
            step={1}
            value={inputValue}
            disabled={!canManage}
            onChange={(event) => setInputValue(event.target.value)}
            onBlur={handleCommitEstimatedEffort}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                inputRef.current?.blur();
              }
            }}
            aria-label={t('portfolio:workspace.project.effort.aria.estimatedEffort', { type: label })}
          />
          <Box component="span">{t('portfolio:workspace.project.effort.values.mdUnit')}</Box>
        </Box>
        <Box component="span" className="kanap-alloc-tag">
          {mode === 'auto'
            ? t('portfolio:dialogs.effortAllocation.chips.autoCalculated')
            : t('portfolio:dialogs.effortAllocation.chips.manual')}
        </Box>
        {canManage && (
          <>
            {mode === 'manual' && (
              <button
                type="button"
                className="kanap-link-teal"
                style={{ marginLeft: 'auto' }}
                onClick={onReset}
              >
                {t('common:buttons.reset')}
              </button>
            )}
            <button
              type="button"
              className="kanap-link-teal"
              style={mode === 'auto' ? { marginLeft: 'auto' } : undefined}
              onClick={onEdit}
            >
              {mode === 'auto'
                ? t('portfolio:dialogs.effortAllocation.actions.manual')
                : t('portfolio:dialogs.effortAllocation.actions.edit')}
            </button>
          </>
        )}
      </Box>

      {hasOrphans && (
        <Box className="kanap-alloc-warning">
          {t('portfolio:dialogs.effortAllocation.messages.orphanedUsers')}
        </Box>
      )}

      <table className="kanap-table">
        <thead>
          <tr>
            <th>{t('portfolio:dialogs.effortAllocation.table.contributor')}</th>
            <th className="r">%</th>
            <th className="r">{t('portfolio:dialogs.effortAllocation.table.md')}</th>
          </tr>
        </thead>
        <tbody>
          {!data ? (
            <tr>
              <td colSpan={3} className="kanap-text-tertiary">
                {t('portfolio:dialogs.effortAllocation.states.loading')}
              </td>
            </tr>
          ) : allocations.length === 0 ? (
            <tr>
              <td colSpan={3} className="kanap-text-tertiary">
                {t('portfolio:dialogs.effortAllocation.states.empty', { effortType: label })}
              </td>
            </tr>
          ) : (
            allocations.map((allocation: AllocationUser) => {
              const percent = allocation.allocation_days != null && estimatedEffort > 0
                ? Math.round(allocation.allocation_days * 1000 / estimatedEffort) / 10 : allocation.allocation_pct;
              const mdValue = estimatedEffort > 0
                ? Math.round((allocation.allocation_days ?? (allocation.allocation_pct / 100) * estimatedEffort) * 10) / 10
                : 0;
              const displayName = `${allocation.first_name || ''} ${allocation.last_name || ''}`.trim() || allocation.email;

              return (
                <tr key={allocation.user_id}>
                  <td>
                    {displayName}
                    {allocation.is_lead && (
                      <Box component="span" className="kanap-lead-tag">
                        {t('portfolio:dialogs.effortAllocation.chips.lead')}
                      </Box>
                    )}
                    {allocation.is_orphaned && (
                      <Box component="span" className="kanap-orphan-tag">
                        {t('portfolio:dialogs.effortAllocation.chips.orphaned')}
                      </Box>
                    )}
                  </td>
                  <td className="r">{formatFigure(percent, locale, 1)}%</td>
                  <td className="r">{formatFigure(mdValue, locale, 1)}</td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </Box>
  );
}

export default function ProjectEffortTab({
  businessAllocationData,
  canContributeToProject,
  canManage,
  canProjectAdmin,
  form,
  itAllocationData,
  onError,
  onRefetch,
  onRefetchBusinessAlloc,
  onRefetchItAlloc,
  onUpdate,
  profileId,
  projectId,
  taskTimeEntries,
  taskTimeSummary,
}: ProjectEffortTabProps) {
  const { t } = useTranslation(['portfolio', 'common', 'errors']);
  const dialogs = useKanapDialogs();
  const locale = useLocale();
  const [logTimeDialogOpen, setLogTimeDialogOpen] = React.useState(false);
  const [editingTimeEntry, setEditingTimeEntry] = React.useState<TimeEntryData | undefined>(undefined);
  const [itAllocationDialogOpen, setItAllocationDialogOpen] = React.useState(false);
  const [businessAllocationDialogOpen, setBusinessAllocationDialogOpen] = React.useState(false);
  const [progress, setProgress] = React.useState(() => Number(form?.execution_progress) || 0);

  React.useEffect(() => {
    setProgress(Number(form?.execution_progress) || 0);
  }, [form?.execution_progress]);

  const itEligibleUsers = React.useMemo<EligibleUser[]>(() => {
    const users: EligibleUser[] = [];
    const seen = new Set<string>();
    if (form?.it_lead_id && form?.it_lead) {
      users.push({
        user_id: form.it_lead_id,
        email: form.it_lead.email,
        first_name: form.it_lead.first_name,
        last_name: form.it_lead.last_name,
        is_lead: true,
        allocation_pct: itAllocationData?.allocations.find((allocation) => allocation.user_id === form.it_lead_id)?.allocation_pct,
      });
      seen.add(form.it_lead_id);
    }
    for (const member of (form?.it_team || [])) {
      if (!seen.has(member.user_id)) {
        users.push({
          user_id: member.user_id,
          email: member.email,
          first_name: member.first_name,
          last_name: member.last_name,
          is_lead: false,
          allocation_pct: itAllocationData?.allocations.find((allocation) => allocation.user_id === member.user_id)?.allocation_pct,
        });
        seen.add(member.user_id);
      }
    }
    return users;
  }, [form?.it_lead, form?.it_lead_id, form?.it_team, itAllocationData?.allocations]);

  const businessEligibleUsers = React.useMemo<EligibleUser[]>(() => {
    const users: EligibleUser[] = [];
    const seen = new Set<string>();
    if (form?.business_lead_id && form?.business_lead) {
      users.push({
        user_id: form.business_lead_id,
        email: form.business_lead.email,
        first_name: form.business_lead.first_name,
        last_name: form.business_lead.last_name,
        is_lead: true,
        allocation_pct: businessAllocationData?.allocations.find((allocation) => allocation.user_id === form.business_lead_id)?.allocation_pct,
      });
      seen.add(form.business_lead_id);
    }
    for (const member of (form?.business_team || [])) {
      if (!seen.has(member.user_id)) {
        users.push({
          user_id: member.user_id,
          email: member.email,
          first_name: member.first_name,
          last_name: member.last_name,
          is_lead: false,
          allocation_pct: businessAllocationData?.allocations.find((allocation) => allocation.user_id === member.user_id)?.allocation_pct,
        });
        seen.add(member.user_id);
      }
    }
    return users;
  }, [businessAllocationData?.allocations, form?.business_lead, form?.business_lead_id, form?.business_team]);

  const estIt = Number(form?.estimated_effort_it) || 0;
  const estBusiness = Number(form?.estimated_effort_business) || 0;
  const estItInputValue = form?.estimated_effort_it != null ? String(Math.round(Number(form.estimated_effort_it))) : '';
  const estBusinessInputValue = form?.estimated_effort_business != null ? String(Math.round(Number(form.estimated_effort_business))) : '';
  const actIt = Number(form?.actual_effort_it) || 0;
  const actBusiness = Number(form?.actual_effort_business) || 0;
  const totalEstimated = estIt + estBusiness;
  const totalActual = actIt + actBusiness;

  const taskTimeHours = taskTimeSummary?.total_hours || 0;
  const projectTimeHours = (form?.time_entries || []).reduce(
    (sum: number, entry: any) => sum + (Number(entry.hours) || 0),
    0,
  );
  const projectEntries = (form?.time_entries || []).map((entry: any) => ({
    ...entry,
    source: 'project' as const,
    source_label: t('workspace.project.effort.values.projectOverhead'),
  }));
  const taskEntries = (taskTimeEntries || []).map((entry: any) => ({
    ...entry,
    source: 'task' as const,
    source_label: entry.task_title || t('workspace.project.effort.values.taskSourceFallback'),
  }));
  const allEntries = [...projectEntries, ...taskEntries].sort((a, b) => {
    const dateA = a.logged_at ? new Date(a.logged_at).getTime() : 0;
    const dateB = b.logged_at ? new Date(b.logged_at).getTime() : 0;
    return dateB - dateA;
  });

  const baselineItVariance = getEffortVariance(form?.estimated_effort_it, form?.baseline_effort_it);
  const baselineBusinessVariance = getEffortVariance(form?.estimated_effort_business, form?.baseline_effort_business);
  const taskTimeMd = taskTimeHours / 8;
  const projectTimeMd = projectTimeHours / 8;
  const actualEffortPct = totalEstimated > 0 ? Math.min(100, Math.round((totalActual / totalEstimated) * 100)) : 0;
  const hasBaseline = form?.baseline_effort_it != null || form?.baseline_effort_business != null;

  return (
    <>
      <Box sx={effortTabSx}>
        <Stack spacing={3}>
          <Box className="kanap-effort-overview">
            <Box className="kanap-ov-group">
              <Box className="kanap-ov-main">
                <Box component="span" className="kanap-ov-label">{t('workspace.project.effort.overview.progress')}</Box>
                <Slider
                  value={progress}
                  onChange={(_, value) => setProgress(value as number)}
                  onChangeCommitted={(_, value) => onUpdate({ execution_progress: value as number })}
                  disabled={!canManage}
                  min={0}
                  max={100}
                  step={5}
                  sx={overviewSliderSx}
                />
                <Box component="span" className="kanap-ov-val">{progress}%</Box>
              </Box>
              <Box component="span" className="kanap-ov-source">{t('workspace.project.effort.overview.setManually')}</Box>
            </Box>
            <Box className="kanap-ov-group">
              <Box className="kanap-ov-main">
                <Box component="span" className="kanap-ov-label">{t('workspace.project.effort.sections.actualEffort')}</Box>
                <Box className="kanap-ov-meter" aria-hidden="true">
                  <Box className="kanap-ov-meter-fill" style={{ width: `${actualEffortPct}%` }} />
                </Box>
                <Box component="span" className="kanap-ov-val">
                  {t('workspace.project.effort.values.actualOfEstimated', { actual: formatFigure(totalActual, locale, 1), estimated: formatFigure(totalEstimated, locale, 1) })}
                </Box>
                {/* Absent without the tasks right: the time of the tasks is not read, which is not zero. */}
                {taskTimeSummary && (
                  <Box component="span" className="kanap-ov-sub">
                    {t('workspace.project.effort.values.actualSplit', { project: formatFigure(projectTimeMd, locale, 1), task: formatFigure(taskTimeMd, locale, 1) })}
                  </Box>
                )}
              </Box>
              <Box component="span" className="kanap-ov-source">{t('workspace.project.effort.overview.fromTimeLog')}</Box>
            </Box>
          </Box>

          <Box className="kanap-section">
            <Box className="kanap-section-head">
              <Typography component="h2" className="kanap-section-title">{t('workspace.project.effort.sections.allocation')}</Typography>
            </Box>
            {/* How the contributors below share the work; a project without a mode works together. */}
            <PropertyRow
              label={t('workspace.project.fields.schedulingMode')}
              hint={t('workspace.project.hints.schedulingMode')}
              sx={{ py: 0, width: 240 }}
            >
              <Select
                value={form?.scheduling_mode || 'collaborative'}
                onChange={(event) => onUpdate({ scheduling_mode: String(event.target.value) })}
                disabled={!canManage}
                variant="standard"
                SelectDisplayProps={{ 'aria-label': t('workspace.project.fields.schedulingMode') }}
                sx={drawerSelectSx}
              >
                {SCHEDULING_MODES.map((mode) => (
                  <MenuItem key={mode} value={mode} sx={drawerMenuItemSx}>
                    {t(`workspace.project.schedulingModes.${mode}`)}
                  </MenuItem>
                ))}
              </Select>
            </PropertyRow>
            <Box className="kanap-alloc-grid">
              <AllocationBlock
                canManage={canManage}
                data={itAllocationData ?? null}
                estimatedEffort={estIt}
                estimatedEffortValue={estItInputValue}
                label={t('dialogs.effortAllocation.effortTypes.it')}
                locale={locale}
                onEdit={() => setItAllocationDialogOpen(true)}
                onCommitEstimatedEffort={(value) => {
                  if (value === '') {
                    onUpdate({ estimated_effort_it: null });
                    return;
                  }
                  const next = Number(value);
                  if (!Number.isFinite(next) || next < 0) return;
                  onUpdate({ estimated_effort_it: next });
                }}
                onReset={async () => {
                  try {
                    await api.delete(`/portfolio/projects/${projectId}/effort-allocations/it`);
                    await onRefetchItAlloc();
                  } catch (error: any) {
                    onError(
                      getApiErrorMessage(error, t, t('workspace.project.effort.messages.resetAllocationsFailed')),
                    );
                  }
                }}
                t={t}
              />
              <AllocationBlock
                canManage={canManage}
                data={businessAllocationData ?? null}
                estimatedEffort={estBusiness}
                estimatedEffortValue={estBusinessInputValue}
                label={t('dialogs.effortAllocation.effortTypes.business')}
                locale={locale}
                onEdit={() => setBusinessAllocationDialogOpen(true)}
                onCommitEstimatedEffort={(value) => {
                  if (value === '') {
                    onUpdate({ estimated_effort_business: null });
                    return;
                  }
                  const next = Number(value);
                  if (!Number.isFinite(next) || next < 0) return;
                  onUpdate({ estimated_effort_business: next });
                }}
                onReset={async () => {
                  try {
                    await api.delete(`/portfolio/projects/${projectId}/effort-allocations/business`);
                    await onRefetchBusinessAlloc();
                  } catch (error: any) {
                    onError(
                      getApiErrorMessage(error, t, t('workspace.project.effort.messages.resetAllocationsFailed')),
                    );
                  }
                }}
                t={t}
              />
            </Box>
          </Box>

          <Box className="kanap-section">
            <Box className="kanap-section-head">
              <Typography component="h2" className="kanap-section-title">{t('workspace.project.effort.sections.actualEffort')}</Typography>
              <button
                type="button"
                className="kanap-link-teal"
                onClick={() => {
                  setEditingTimeEntry(undefined);
                  setLogTimeDialogOpen(true);
                }}
                disabled={!canContributeToProject}
              >
                {t('workspace.project.effort.actions.logTime')}
              </button>
            </Box>

            <Box>
              <table className="kanap-table">
                <thead>
                  <tr>
                    <th>{t('workspace.project.effort.fields.date')}</th>
                    <th>{t('workspace.project.effort.fields.source')}</th>
                    <th>{t('workspace.project.effort.fields.person')}</th>
                    <th>{t('workspace.project.effort.fields.type')}</th>
                    <th className="r">{t('workspace.project.effort.fields.hours')}</th>
                    <th>{t('workspace.project.effort.fields.notes')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {allEntries.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="kanap-text-tertiary">{t('workspace.project.effort.states.noTimeLogged')}</td>
                    </tr>
                  ) : (
                    allEntries.map((entry: any) => {
                      const canEditEntry = entry.source === 'project'
                        && canContributeToProject
                        && (
                          canProjectAdmin
                          || entry.logged_by_id === profileId
                          || entry.user_id === profileId
                        );
                      const personName = [entry.user_first_name, entry.user_last_name].filter(Boolean).join(' ') || entry.user_email || '-';
                      const sourceContent = entry.source === 'task' && entry.task_id ? (
                        <TextTooltip asChild title={entry.source_label}>
                          <a
                            className="kanap-link-subtle"
                            href={buildItemPath('task', itemAddress('task', { id: entry.task_id, item_number: entry.task_item_number }))}
                          >
                            {entry.source_label}
                          </a>
                        </TextTooltip>
                      ) : (
                        <TextTooltip asChild title={entry.source_label}>
                          <Box component="span" className="kanap-text-tertiary">
                            {entry.source_label}
                          </Box>
                        </TextTooltip>
                      );

                      return (
                        <tr key={`${entry.source}-${entry.id}`}>
                          <td>{formatShortDate(entry.logged_at, locale, { empty: '-' })}</td>
                          <td>{sourceContent}</td>
                          <td>{personName}</td>
                          <td className="kanap-text-tertiary">
                            {entry.category === 'it'
                              ? t('dialogs.logTime.categories.it')
                              : t('dialogs.logTime.categories.business')}
                          </td>
                          <td className="r">{t('workspace.project.effort.values.hoursValue', { hours: formatLocaleFigure(Number(entry.hours) || 0, locale, 2) })}</td>
                          <td className="kanap-text-tertiary">{entry.notes || '-'}</td>
                          <td>
                            {canEditEntry && (
                              <Stack direction="row" spacing={0}>
                                <TextTooltip asChild title={t('actions.edit')}>
                                  <IconButton
                                    size="small"
                                    onClick={() => {
                                      setEditingTimeEntry({
                                        id: entry.id,
                                        category: entry.category,
                                        user_id: entry.user_id,
                                        hours: entry.hours,
                                        notes: entry.notes,
                                        logged_at: entry.logged_at,
                                      });
                                      setLogTimeDialogOpen(true);
                                    }}
                                    aria-label={t('actions.edit')}
                                  >
                                    <EditIcon fontSize="small" />
                                  </IconButton>
                                </TextTooltip>
                                <TextTooltip asChild title={t('common:buttons.delete')}>
                                  <IconButton
                                    size="small"
                                    onClick={async () => {
                                      if (!(await dialogs.confirm({
                                        message: t('dialogs.logTime.confirmDelete'),
                                        confirmLabel: t('common:buttons.delete'),
                                        intent: 'danger',
                                      }))) return;
                                      try {
                                        await api.delete(`/portfolio/projects/${projectId}/time-entries/${entry.id}`);
                                        await onRefetch();
                                      } catch (error: any) {
                                        onError(
                                          getApiErrorMessage(error, t, t('workspace.project.effort.messages.deleteTimeEntryFailed')),
                                        );
                                      }
                                    }}
                                    aria-label={t('common:buttons.delete')}
                                  >
                                    <DeleteIcon fontSize="small" />
                                  </IconButton>
                                </TextTooltip>
                              </Stack>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </Box>
          </Box>

          {hasBaseline && (
            <Box className="kanap-section">
              <Box className="kanap-section-head">
                <Typography component="h2" className="kanap-section-title">
                  {t('workspace.project.effort.sections.effortBaseline')}
                  <Box component="span" className="kanap-section-subtitle">{t('workspace.project.effort.sections.capturedAtInProgress')}</Box>
                </Typography>
              </Box>
              <table className="kanap-bl-table">
                <thead>
                  <tr>
                    <th />
                    <th>{t('workspace.project.effort.baseline.itEffort')}</th>
                    <th>{t('workspace.project.effort.baseline.businessEffort')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <Tooltip title={t('workspace.project.effort.baseline.estimatedTooltip')}>
                        <Box component="span" className="kanap-bl-label">{t('workspace.project.effort.baseline.estimated')}</Box>
                      </Tooltip>
                    </td>
                    <td>{t('workspace.project.effort.values.mdValue', { value: formatFigure(estIt, locale, 1) })}</td>
                    <td>{t('workspace.project.effort.values.mdValue', { value: formatFigure(estBusiness, locale, 1) })}</td>
                  </tr>
                  <tr>
                    <td>
                      <Tooltip title={t('workspace.project.effort.baseline.baselineTooltip')}>
                        <Box component="span" className="kanap-bl-label">{t('workspace.project.effort.baseline.baseline')}</Box>
                      </Tooltip>
                    </td>
                    <td>{form?.baseline_effort_it != null ? t('workspace.project.effort.values.mdValue', { value: formatFigure(Number(form.baseline_effort_it), locale, 1) }) : '-'}</td>
                    <td>{form?.baseline_effort_business != null ? t('workspace.project.effort.values.mdValue', { value: formatFigure(Number(form.baseline_effort_business), locale, 1) }) : '-'}</td>
                  </tr>
                  <tr>
                    <td>
                      <Tooltip title={t('workspace.project.effort.baseline.varianceTooltip')}>
                        <Box component="span" className="kanap-bl-label">{t('workspace.project.effort.baseline.variance')}</Box>
                      </Tooltip>
                    </td>
                    <td>
                      {baselineItVariance != null ? (
                        <Box component="span" className={baselineItVariance > 0 ? 'kanap-bl-late' : 'kanap-bl-ok'}>
                          {formatEffortVariance(t, baselineItVariance, locale)}
                        </Box>
                      ) : '-'}
                    </td>
                    <td>
                      {baselineBusinessVariance != null ? (
                        <Box component="span" className={baselineBusinessVariance > 0 ? 'kanap-bl-late' : 'kanap-bl-ok'}>
                          {formatEffortVariance(t, baselineBusinessVariance, locale)}
                        </Box>
                      ) : '-'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </Box>
          )}
        </Stack>
      </Box>

      <LogTimeDialog
        open={logTimeDialogOpen}
        onClose={() => {
          setLogTimeDialogOpen(false);
          setEditingTimeEntry(undefined);
        }}
        projectId={projectId}
        onSuccess={() => {
          void onRefetch();
        }}
        editEntry={editingTimeEntry}
      />

      <EffortAllocationDialog
        open={itAllocationDialogOpen}
        onClose={() => setItAllocationDialogOpen(false)}
        projectId={projectId}
        effortType="it"
        eligibleUsers={itEligibleUsers}
        estimatedEffort={Number(form?.estimated_effort_it) || 0}
        onSuccess={() => {
          void onRefetchItAlloc();
        }}
      />

      <EffortAllocationDialog
        open={businessAllocationDialogOpen}
        onClose={() => setBusinessAllocationDialogOpen(false)}
        projectId={projectId}
        effortType="business"
        eligibleUsers={businessEligibleUsers}
        estimatedEffort={Number(form?.estimated_effort_business) || 0}
        onSuccess={() => {
          void onRefetchBusinessAlloc();
        }}
      />
    </>
  );
}
