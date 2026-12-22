import TextTooltip from '../../../../components/workspace/TextTooltip';
import React from 'react';
import {
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Divider,
  IconButton,
  InputAdornment,
  ListItemIcon,
  ListItemText,
  Link,
  Menu,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { tableCellTextFieldSx } from '../../../../theme/formSx';
import type { SxProps, Theme } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import EventIcon from '@mui/icons-material/Event';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import LinkIcon from '@mui/icons-material/Link';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import api from '../../../../api';
import { useAuth } from '../../../../auth/AuthContext';
import { KanapDialog, PropertyRow, StatusDot, useKanapDialogs } from '../../../../components/design';
import { useTheme } from '@mui/material/styles';
import DateEUField from '../../../../components/fields/DateEUField';
import DateCalendarPopover from '../../../../components/fields/DateCalendarPopover';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import { useLocale } from '../../../../i18n/useLocale';
import {
  getMilestoneStatusLabel,
  getPhaseStatusLabel,
  getTaskStatusLabel,
  getTaskStatusOptions,
} from '../../../../utils/portfolioI18n';
import { getDotColor, TASK_STATUS_COLORS } from '../../../../utils/statusColors';
import { computePhaseAnomalies, outsideProjectDates, type PhaseAnomaly } from '../../../../utils/phaseAnomalies';
import { localTodayYmd } from '../../../../lib/datetime';
import { formatItemRef } from '../../../../utils/item-ref';
import { Link as RouterLink } from 'react-router-dom';
import { ROADMAP_STATUSES, roadmapHref } from '../../components/roadmap-board/RoadmapLinkButton';
import { useRoadmap } from '../../components/roadmap-board/useRoadmap';
import { ProjectTimeline } from '../../components/ProjectTimeline';
import { useDoneRequiresTime } from '../../../tasks/hooks/useDoneRequiresTime';
import ProjectScheduleStrip from './ProjectScheduleStrip';
import {
  ANOMALY_ICON_WIDTH,
  fitNameColumns,
  fixedWidth,
  MILESTONE_COLUMNS,
  MILESTONE_NAME_CHROME,
  PHASE_COLUMNS,
  PHASE_NAME_CHROME,
  PHASE_NAME_FIELD_PADDING,
  PHASE_TEXT_CHROME,
  textMeasurer,
  useElementWidth,
  useFontsLoaded,
} from './timelineColumns';

type ProjectTimelineTabProps = {
  canManage: boolean;
  form: any;
  projectId: string;
  onError: (message: string) => void;
  onNavigateToTask: (path: string) => void;
  onRefetch: () => Promise<unknown>;
  onSetForm: React.Dispatch<React.SetStateAction<any>>;
  /** Saves the project's own dates, as its page saves any field of the project. */
  onUpdate: (patch: Record<string, any>) => void;
};

type SortablePhaseRowProps = {
  canManage: boolean;
  milestones: any[];
  onError: (message: string) => void;
  onNavigateToTask: (path: string) => void;
  onRefetch: () => Promise<unknown>;
  onSetForm: React.Dispatch<React.SetStateAction<any>>;
  phase: any;
  projectId: string;
  index: number;
  tasks: any[];
  expanded: boolean;
  onToggleExpand: () => void;
  onTaskUpdate: (taskId: string, patch: Record<string, any>) => void;
  anomalies: PhaseAnomaly[];
  onLinkExistingTask: () => void;
  /** The name as it is when its field takes the focus (the saved name, while the field is emptied). */
  onNameFocus: (phaseId: string, name: string) => void;
};

/** The phase table's columns: #, expand, name, start, end, status, milestone, actions. */
const PHASE_COLUMN_COUNT = 8;
/**
 * A phase or task status select in the phase table: 4px inside its border and the arrow 2px from
 * it, so "Abgeschlossen" (94px) holds whole in its 140px with the dot and the arrow.
 */
const statusSelectSx = {
  '&.MuiInputBase-root': { pl: '4px', pr: '4px' },
  // Doubled class: the theme reserves 24px for the arrow with the same weight.
  '& .MuiSelect-select.MuiSelect-select': { paddingRight: '20px !important' },
  '& .MuiSelect-icon': { right: 2 },
} as const;
/** The phase's name field: 4px inside its border, as the date fields of its row. */
const phaseNameFieldSx = { '& .MuiInputBase-root': { px: `${PHASE_NAME_FIELD_PADDING}px` } } as const;
/** A table too wide for the tab scrolls in this frame; the tab never does (`contain` keeps its width out). */
const tableFrameSx = { overflowX: 'auto', contain: 'inline-size' } as const;

/** The project's own dates, under the schedule strip. A cleared constraint is sent as none. */
const SCHEDULE_FIELDS = [
  { field: 'planned_start', label: 'workspace.project.fields.plannedStart', patch: (value: string) => ({ planned_start: value }) },
  { field: 'planned_end', label: 'workspace.project.fields.plannedEnd', patch: (value: string) => ({ planned_end: value }) },
  { field: 'not_before', label: 'workspace.project.fields.notBefore', patch: (value: string) => ({ not_before: value || null }) },
  { field: 'deadline', label: 'workspace.project.fields.deadline', patch: (value: string) => ({ deadline: value || null }) },
] as const;

function getDateVariance(planned: string | null, baseline: string | null): number | null {
  if (!planned || !baseline) return null;
  const [plannedYear, plannedMonth, plannedDay] = getDatePart(planned).split('-').map(Number);
  const [baselineYear, baselineMonth, baselineDay] = getDatePart(baseline).split('-').map(Number);
  if (!plannedYear || !plannedMonth || !plannedDay || !baselineYear || !baselineMonth || !baselineDay) return null;
  const plannedTime = Date.UTC(plannedYear, plannedMonth - 1, plannedDay);
  const baselineTime = Date.UTC(baselineYear, baselineMonth - 1, baselineDay);
  return Math.round((plannedTime - baselineTime) / (1000 * 60 * 60 * 24));
}

function getDatePart(value: string | null | undefined): string {
  if (!value) return '';
  return value.includes('T') ? value.split('T')[0] : value;
}

function formatShortDate(value: string | null | undefined, locale: string): string {
  const datePart = getDatePart(value);
  if (!datePart) return '–';
  const [yearText, monthText, dayText] = datePart.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (!year || !month || !day) return '–';

  const date = new Date(year, month - 1, day);
  const parts = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).formatToParts(date);
  const dayPart = parts.find((part) => part.type === 'day')?.value;
  const monthPart = parts.find((part) => part.type === 'month')?.value;
  const yearPart = parts.find((part) => part.type === 'year')?.value;

  return [dayPart, monthPart, yearPart].filter(Boolean).join(' ') || '–';
}

function formatCompactVariance(diff: number | null): { days: number; tone: 'late' | 'early' } | null {
  if (diff == null || diff === 0) return null;
  return {
    days: Math.abs(diff),
    tone: diff > 0 ? 'late' : 'early',
  };
}

function getPhaseStatusColorName(status: string): string {
  if (status === 'completed') return 'success';
  if (status === 'in_progress') return 'info';
  if (status === 'pending') return 'warning';
  return 'default';
}

function PhaseStatusValue({ status }: { status: string }) {
  const { t } = useTranslation(['portfolio']);
  const theme = useTheme();

  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
      <StatusDot size={7} color={getDotColor(getPhaseStatusColorName(status), theme.palette.mode)} />
      <Box component="span" sx={(theme) => ({ fontSize: 13, fontWeight: 400, color: theme.palette.kanap.text.primary, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>
        {getPhaseStatusLabel(t, status)}
      </Box>
    </Box>
  );
}

function TaskStatusValue({ status }: { status: string }) {
  const { t } = useTranslation(['portfolio']);
  const colorName = TASK_STATUS_COLORS[status] || 'default';
  const theme = useTheme();

  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
      <StatusDot size={7} color={getDotColor(colorName, theme.palette.mode)} />
      <Box component="span" sx={(theme) => ({ fontSize: 13, fontWeight: 400, color: theme.palette.kanap.text.primary, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>
        {getTaskStatusLabel(t, status)}
      </Box>
    </Box>
  );
}

const ANOMALY_MESSAGE_KEYS: Record<PhaseAnomaly['code'], { key: string; fallback: string }> = {
  phase_completed_with_open_tasks: {
    key: 'workspace.project.timeline.anomalies.completedWithOpenTasks',
    fallback: 'Phase marked complete but some tasks are still open.',
  },
  phase_end_before_task_end: {
    key: 'workspace.project.timeline.anomalies.endBeforeTaskEnd',
    fallback: 'A linked task is due after the phase end date.',
  },
  outside_project_dates: {
    key: 'workspace.project.timeline.anomalies.outsideDates',
    fallback: 'Outside the planned project dates.',
  },
  phase_overdue: {
    key: 'workspace.project.timeline.anomalies.overdue',
    fallback: 'The phase end date has passed but it is not complete.',
  },
};

function TimelineAnomalyIndicator({ anomalies }: { anomalies: PhaseAnomaly[] }) {
  const { t } = useTranslation(['portfolio']);
  if (!anomalies.length) return null;

  const messages = anomalies.map(({ code }) => t(ANOMALY_MESSAGE_KEYS[code].key, { defaultValue: ANOMALY_MESSAGE_KEYS[code].fallback }));
  const hasError = anomalies.some((anomaly) => anomaly.severity === 'error');
  const Icon = hasError ? ErrorOutlineIcon : WarningAmberIcon;
  const colorKey = hasError ? 'error.main' : 'warning.main';

  return (
    <Tooltip
      title={(
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          {messages.map((message) => <span key={message}>{message}</span>)}
        </Box>
      )}
    >
      <Box component="span" role="img" aria-label={messages.join(' ')} tabIndex={0} sx={{ display: 'inline-flex' }}>
        <Icon sx={{ fontSize: 18, color: colorKey, flexShrink: 0 }} />
      </Box>
    </Tooltip>
  );
}

function AssigneeName({ name }: { name: string | null }) {
  if (!name) {
    return (
      <Box component="span" sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.tertiary })}>—</Box>
    );
  }
  return (
    <Tooltip title={name}>
      <Box
        component="span"
        sx={(theme) => ({
          flex: '0 1 auto',
          minWidth: 0,
          maxWidth: 120,
          fontSize: 13,
          color: theme.palette.kanap.text.secondary,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        })}
      >
        {name}
      </Box>
    </Tooltip>
  );
}

function CompactPhaseDateField({
  disabled,
  locale,
  onChangeYmd,
  valueYmd,
}: {
  disabled?: boolean;
  locale: string;
  onChangeYmd: (next: string) => void;
  valueYmd?: string | null;
}) {
  const { t } = useTranslation(['common']);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const [calendarAnchor, setCalendarAnchor] = React.useState<HTMLElement | null>(null);
  const [focused, setFocused] = React.useState(false);
  const normalizedYmd = getDatePart(valueYmd);

  // The calendar hangs from the field's input box.
  const openPicker = () => {
    if (disabled) return;
    setCalendarAnchor(rootRef.current?.querySelector<HTMLElement>('.MuiInputBase-root') ?? null);
  };

  return (
    <Box
      ref={rootRef}
      className="kanap-phase-date-field"
      sx={{
        position: 'relative',
        '&:hover .kanap-phase-calendar-button': {
          opacity: disabled ? 0 : 1,
        },
      }}
    >
      <TextField
        value={formatShortDate(valueYmd, locale)}
        disabled={disabled}
        fullWidth
        onClick={openPicker}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openPicker();
          }
        }}
        inputProps={{ readOnly: true }}
        InputProps={{
          endAdornment: (
            <InputAdornment position="end">
              <IconButton
                className="kanap-phase-calendar-button"
                size="small"
                onClick={(event) => {
                  event.stopPropagation();
                  openPicker();
                }}
                aria-label={t('common:labels.openCalendar')}
                tabIndex={-1}
                disabled={disabled}
                sx={{
                  opacity: focused && !disabled ? 1 : 0,
                  transition: 'opacity 0.15s',
                  p: '2px',
                }}
              >
                <EventIcon sx={{ fontSize: 15 }} />
              </IconButton>
            </InputAdornment>
          ),
        }}
        sx={[tableCellTextFieldSx, (theme) => ({
          '& .MuiInputBase-root': {
            px: '4px',
            color: theme.palette.kanap.text.primary,
            fontFamily: theme.typography.fontFamily,
            fontSize: 13,
            fontWeight: 400,
            cursor: disabled ? 'default' : 'pointer',
          },
          '& .MuiInputBase-input': {
            p: '0 !important',
            height: 20,
            fontFamily: theme.typography.fontFamily,
            fontSize: 13,
            fontWeight: 400,
            cursor: disabled ? 'default' : 'pointer',
          },
          '& .MuiInputAdornment-root': {
            m: 0,
          },
        })]}
      />
      <DateCalendarPopover
        anchorEl={calendarAnchor}
        open={!!calendarAnchor}
        valueYmd={normalizedYmd}
        onSelect={onChangeYmd}
        onClose={() => setCalendarAnchor(null)}
        allowClear
      />
    </Box>
  );
}

const sectionSx: SxProps<Theme> = {
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
};

const sectionHeadSx: SxProps<Theme> = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: '16px',
};

const sectionTitleSx: SxProps<Theme> = (theme) => ({
  fontSize: 14,
  fontWeight: 500,
  lineHeight: 1.4,
  color: theme.palette.kanap.text.primary,
});

const linkTealButtonSx: SxProps<Theme> = (theme) => ({
  minWidth: 0,
  height: 'auto',
  p: 0,
  color: theme.palette.kanap.teal,
  fontSize: 12,
  fontWeight: 400,
  lineHeight: 1.4,
  '&:hover': {
    bgcolor: 'transparent',
    textDecoration: 'underline',
    textUnderlineOffset: '2px',
  },
});

const phaseTableSx: SxProps<Theme> = (theme) => ({
  tableLayout: 'fixed',
  '& .MuiTableCell-head': {
    fontSize: 12,
    fontWeight: 500,
    color: theme.palette.kanap.text.tertiary,
    textAlign: 'left',
    p: '5px 2px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
  },
  '& .MuiTableCell-body': {
    fontSize: 13,
    fontWeight: 400,
    color: theme.palette.kanap.text.primary,
    p: '6px 2px',
    borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
    verticalAlign: 'middle',
  },
  // The task rows of an expanded phase, in the phase's columns.
  '& .kanap-phase-task-row .MuiTableCell-body': {
    bgcolor: theme.palette.kanap.bg.hover,
    py: '4px',
  },
  '& .kanap-phase-row:hover .MuiTableCell-body': {
    bgcolor: theme.palette.action.hover,
  },
  '& .kanap-phase-row:focus-within .phase-row-actions, & .kanap-phase-row:hover .phase-row-actions': {
    opacity: 1,
  },
  '& .phase-row-actions': {
    opacity: 0,
    transition: 'opacity 0.15s',
  },
  '& .kanap-phase-index': {
    fontSize: 13,
    fontWeight: 400,
    color: theme.palette.kanap.text.tertiary,
  },
  '& .kanap-phase-index svg': {
    color: theme.palette.kanap.text.tertiary,
    fontSize: 15,
  },
  '& .MuiInputBase-input': {
    fontFamily: theme.typography.fontFamily,
    fontSize: 13,
    fontWeight: 400,
    color: theme.palette.kanap.text.primary,
  },
  '& .MuiInputBase-input.Mui-disabled, & .MuiInputBase-root.Mui-disabled .MuiSelect-select': {
    WebkitTextFillColor: theme.palette.kanap.text.primary,
    color: theme.palette.kanap.text.primary,
  },
  '& .MuiInput-root:before, & .MuiInput-root:hover:not(.Mui-disabled):before, & .MuiInput-root:after': {
    borderBottom: 0,
  },
  '& .MuiSelect-select': {
    display: 'flex',
    alignItems: 'center',
    // Reserve room on the right so the value text never slides under the caret.
    padding: '0 20px 0 0 !important',
    minHeight: '20px !important',
    overflow: 'hidden',
  },
  '& .MuiSelect-icon': {
    color: theme.palette.kanap.text.tertiary,
    fontSize: 18,
  },
});

// Milestone table: naked inputs (no underline) + dense cells, matching the design charter.
const milestoneTableSx: SxProps<Theme> = (theme) => ({
  tableLayout: 'fixed',
  '& .MuiTableCell-head': {
    fontSize: 12,
    fontWeight: 500,
    color: theme.palette.kanap.text.tertiary,
    textAlign: 'left',
    p: '5px 4px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
  },
  '& .MuiTableCell-body': {
    fontSize: 13,
    fontWeight: 400,
    color: theme.palette.kanap.text.primary,
    p: '6px 4px',
    borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
    verticalAlign: 'middle',
  },
  '& .MuiInputBase-input': {
    fontFamily: theme.typography.fontFamily,
    fontSize: 13,
    fontWeight: 400,
    color: theme.palette.kanap.text.primary,
  },
  '& .MuiInputBase-input.Mui-disabled, & .MuiInputBase-root.Mui-disabled .MuiSelect-select': {
    WebkitTextFillColor: theme.palette.kanap.text.primary,
    color: theme.palette.kanap.text.primary,
  },
  '& .MuiInput-root:before, & .MuiInput-root:hover:not(.Mui-disabled):before, & .MuiInput-root:after': {
    borderBottom: 0,
  },
  '& .MuiSelect-select': {
    display: 'flex',
    alignItems: 'center',
    // The value text stops before the caret.
    padding: '0 22px 0 0 !important',
    minHeight: '20px !important',
    overflow: 'hidden',
  },
  '& .MuiSelect-icon': {
    color: theme.palette.kanap.text.tertiary,
    fontSize: 18,
  },
});

const timelineTableSx: SxProps<Theme> = (theme) => ({
  // As wide as its content: the dates stay next to their line's name.
  width: 'auto',
  borderCollapse: 'collapse',
  '& .MuiTableCell-head': {
    fontSize: 12,
    fontWeight: 500,
    color: theme.palette.kanap.text.tertiary,
    textAlign: 'left',
    p: '6px 32px 6px 0',
    whiteSpace: 'nowrap',
    borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
  },
  '& .MuiTableCell-body': {
    fontSize: 13,
    p: '8px 32px 8px 0',
    whiteSpace: 'nowrap',
    borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
    verticalAlign: 'baseline',
  },
  '& .kanap-tl-label': {
    fontSize: 12,
    fontWeight: 500,
    color: theme.palette.kanap.text.tertiary,
    borderBottom: `1px dotted ${theme.palette.kanap.text.tertiary}`,
  },
  '& .kanap-tl-link': { fontSize: 12, fontWeight: 500 },
  '& .kanap-tl-value': {
    color: theme.palette.kanap.text.primary,
  },
  '& .kanap-tl-variance': {
    whiteSpace: 'nowrap',
  },
  '& .kanap-bl-late': {
    color: theme.palette.kanap.danger,
    fontSize: 12,
  },
  '& .kanap-bl-early': {
    color: getDotColor('success', theme.palette.mode),
    fontSize: 12,
  },
});

function SortablePhaseRow({
  canManage,
  milestones,
  onError,
  onNavigateToTask,
  onRefetch,
  onSetForm,
  phase,
  projectId,
  index,
  tasks,
  expanded,
  onToggleExpand,
  onTaskUpdate,
  anomalies,
  onLinkExistingTask,
  onNameFocus,
}: SortablePhaseRowProps) {
  const { t } = useTranslation(['portfolio', 'common', 'errors']);
  const dialogs = useKanapDialogs();
  const { hasLevel } = useAuth();
  const locale = useLocale();
  const [addMenuAnchor, setAddMenuAnchor] = React.useState<null | HTMLElement>(null);
  /** The name as it was when the field took the focus, given back if it is left empty. */
  const savedName = React.useRef<string>(phase.name);
  const canCreateTask = hasLevel('tasks', 'member');
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: phase.id, disabled: !canManage });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    backgroundColor: isDragging ? 'rgba(25, 118, 210, 0.08)' : undefined,
  };

  const taskCount = tasks.length;

  return (
    <>
      <TableRow ref={setNodeRef} style={style} className="kanap-phase-row">
        <TableCell className="kanap-phase-index">
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            {canManage && (
              <Box
                component="span"
                className="kanap-phase-drag-handle"
                sx={{ display: 'inline-flex', cursor: 'grab', touchAction: 'none' }}
                {...attributes}
                {...listeners}
              >
                <DragIndicatorIcon />
              </Box>
            )}
            <span>{index + 1}</span>
          </Box>
        </TableCell>
        <TableCell className="kanap-phase-expand">
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
            <IconButton
              size="small"
              aria-label={expanded
                ? t('workspace.project.timeline.actions.collapsePhase', { defaultValue: 'Hide tasks' })
                : t('workspace.project.timeline.actions.expandPhase', { defaultValue: 'Show tasks' })}
              onClick={(event) => {
                event.stopPropagation();
                onToggleExpand();
              }}
              sx={{ p: '2px' }}
            >
              {expanded ? <KeyboardArrowDownIcon sx={{ fontSize: 18 }} /> : <KeyboardArrowRightIcon sx={{ fontSize: 18 }} />}
            </IconButton>
            {taskCount > 0 && (
              <TextTooltip asChild title={t('workspace.project.timeline.actions.expandPhase', { defaultValue: 'Show tasks' })}>
                <Box
                  component="span"
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleExpand();
                  }}
                  sx={(theme) => ({
                    minWidth: 18,
                    height: 18,
                    px: '5px',
                    borderRadius: '9px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    fontSize: 11,
                    fontWeight: 500,
                    lineHeight: 1,
                    color: theme.palette.kanap.text.secondary,
                    bgcolor: theme.palette.kanap.bg.hover,
                  })}
                >
                  {taskCount}
                </Box>
              </TextTooltip>
            )}
          </Box>
        </TableCell>
      <TableCell>
        <TextField
          size="small"
          value={phase.name}
          fullWidth
          disabled={!canManage}
          // 4px inside the field, as the date fields beside it.
          sx={[tableCellTextFieldSx, phaseNameFieldSx]}
          // The phase's anomalies sit at the end of its name, leaving the status its whole width.
          InputProps={anomalies.length > 0 ? {
            endAdornment: (
              <InputAdornment position="end" sx={{ ml: '4px' }}>
                <TimelineAnomalyIndicator anomalies={anomalies} />
              </InputAdornment>
            ),
          } : undefined}
          onChange={(event) => {
            const nextName = event.target.value;
            onSetForm((prev: any) => ({
              ...prev,
              phases: (prev?.phases || []).map((current: any) =>
                current.id === phase.id ? { ...current, name: nextName } : current
              ),
            }));
          }}
          onFocus={() => { savedName.current = phase.name; onNameFocus(phase.id, phase.name); }}
          onBlur={async () => {
            // A phase keeps a name: one emptied takes back the name it had, and nothing is sent.
            if (!String(phase.name ?? '').trim()) {
              const previous = savedName.current;
              onSetForm((prev: any) => ({
                ...prev,
                phases: (prev?.phases || []).map((current: any) =>
                  current.id === phase.id ? { ...current, name: previous } : current
                ),
              }));
              return;
            }
            try {
              await api.patch(`/portfolio/projects/${projectId}/phases/${phase.id}`, { name: phase.name });
              await onRefetch();
            } catch (error: any) {
              onError(
                getApiErrorMessage(error, t, t('workspace.project.timeline.messages.updatePhaseFailed')),
              );
            }
          }}
        />
      </TableCell>
      <TableCell>
        <CompactPhaseDateField
          valueYmd={phase.planned_start || ''}
          locale={locale}
          disabled={!canManage}
          onChangeYmd={async (value) => {
            onSetForm((prev: any) => ({
              ...prev,
              phases: (prev?.phases || []).map((current: any) =>
                current.id === phase.id ? { ...current, planned_start: value } : current
              ),
            }));
            try {
              await api.patch(`/portfolio/projects/${projectId}/phases/${phase.id}`, { planned_start: value || null });
              await onRefetch();
            } catch (error: any) {
              onError(
                getApiErrorMessage(error, t, t('workspace.project.timeline.messages.updatePhaseFailed')),
              );
            }
          }}
        />
      </TableCell>
      <TableCell>
        <CompactPhaseDateField
          valueYmd={phase.planned_end || ''}
          locale={locale}
          disabled={!canManage}
          onChangeYmd={async (value) => {
            onSetForm((prev: any) => ({
              ...prev,
              phases: (prev?.phases || []).map((current: any) =>
                current.id === phase.id ? { ...current, planned_end: value } : current
              ),
            }));
            try {
              await api.patch(`/portfolio/projects/${projectId}/phases/${phase.id}`, { planned_end: value || null });
              await onRefetch();
            } catch (error: any) {
              onError(
                getApiErrorMessage(error, t, t('workspace.project.timeline.messages.updatePhaseFailed')),
              );
            }
          }}
        />
      </TableCell>
      <TableCell>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Select
            size="small"
            value={phase.status || 'pending'}
            fullWidth
            disabled={!canManage}
            renderValue={(value) => <PhaseStatusValue status={String(value)} />}
            onChange={async (event) => {
              const nextStatus = event.target.value;
              onSetForm((prev: any) => ({
                ...prev,
                phases: (prev?.phases || []).map((current: any) =>
                  current.id === phase.id ? { ...current, status: nextStatus } : current
                ),
              }));
              try {
                await api.patch(`/portfolio/projects/${projectId}/phases/${phase.id}`, { status: nextStatus });
                await onRefetch();
              } catch (error: any) {
                onError(
                  getApiErrorMessage(error, t, t('workspace.project.timeline.messages.updatePhaseFailed')),
                );
              }
            }}
            sx={[tableCellTextFieldSx, statusSelectSx, { flex: 1, minWidth: 0 }]}
          >
            <MenuItem value="pending"><PhaseStatusValue status="pending" /></MenuItem>
            <MenuItem value="in_progress"><PhaseStatusValue status="in_progress" /></MenuItem>
            <MenuItem value="completed"><PhaseStatusValue status="completed" /></MenuItem>
          </Select>
        </Box>
      </TableCell>
      <TableCell sx={{ textAlign: 'center' }}>
        <Checkbox
          size="small"
          checked={!!milestones.find((milestone: any) => milestone.phase_id === phase.id)}
          disabled={!canManage}
          onChange={async (event) => {
            try {
              await api.post(`/portfolio/projects/${projectId}/phases/${phase.id}/toggle-milestone`, {
                enabled: event.target.checked,
                milestone_name: t('workspace.project.timeline.defaults.phaseComplete', { phase: phase.name }),
              });
              await onRefetch();
            } catch (error: any) {
              onError(
                getApiErrorMessage(error, t, t('workspace.project.timeline.messages.toggleMilestoneFailed')),
              );
            }
          }}
        />
      </TableCell>
      <TableCell>
        <Stack className="phase-row-actions" direction="row" spacing={0}>
          <TextTooltip asChild title={t('workspace.project.timeline.actions.addTaskToPhase')}>
            <IconButton
              size="small"
              disabled={!canManage}
              sx={{ p: '2px' }}
              aria-label={t('workspace.project.timeline.actions.addTaskToPhase')}
              onClick={(event) => setAddMenuAnchor(event.currentTarget)}
            >
              <AddIcon fontSize="small" />
            </IconButton>
          </TextTooltip>
          <Menu
            anchorEl={addMenuAnchor}
            open={Boolean(addMenuAnchor)}
            onClose={() => setAddMenuAnchor(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          >
            {canCreateTask && (
              <MenuItem
                onClick={() => {
                  setAddMenuAnchor(null);
                  // The project's page adds the project, by its reference, and the way back.
                  onNavigateToTask(`/portfolio/tasks/new/overview?phaseId=${phase.id}`);
                }}
              >
                <ListItemIcon><NoteAddIcon fontSize="small" /></ListItemIcon>
                <ListItemText>{t('workspace.project.timeline.actions.newTaskInPhase', { defaultValue: 'New task' })}</ListItemText>
              </MenuItem>
            )}
            <MenuItem
              onClick={() => {
                setAddMenuAnchor(null);
                onLinkExistingTask();
              }}
            >
              <ListItemIcon><LinkIcon fontSize="small" /></ListItemIcon>
              <ListItemText>{t('workspace.project.timeline.actions.linkExistingTask', { defaultValue: 'Link existing task' })}</ListItemText>
            </MenuItem>
          </Menu>
          <TextTooltip asChild title={t('workspace.project.timeline.actions.deletePhase')}>
            <IconButton
              size="small"
              disabled={!canManage}
              sx={{ p: '2px' }}
              aria-label={t('workspace.project.timeline.actions.deletePhase')}
              onClick={async () => {
                if (!(await dialogs.confirm({
                  message: t('workspace.project.timeline.dialogs.confirmDeletePhase'),
                  confirmLabel: t('common:buttons.delete'),
                  intent: 'danger',
                }))) return;
                try {
                  await api.delete(`/portfolio/projects/${projectId}/phases/${phase.id}`);
                  await onRefetch();
                } catch (error: any) {
                  onError(
                    getApiErrorMessage(error, t, t('workspace.project.timeline.messages.deletePhaseFailed')),
                  );
                }
              }}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </TextTooltip>
          </Stack>
        </TableCell>
      </TableRow>
      {expanded && taskCount === 0 && (
        <TableRow className="kanap-phase-task-row">
          <TableCell colSpan={2} />
          <TableCell colSpan={PHASE_COLUMN_COUNT - 2}>
            <Typography sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.tertiary, m: 0, pl: '8px' })}>
              {t('workspace.project.timeline.states.noPhaseTasks', { defaultValue: 'No tasks in this phase.' })}
            </Typography>
          </TableCell>
        </TableRow>
      )}
      {/* An expanded phase's tasks are rows of the phase table: their dates and status sit in its columns. */}
      {expanded && tasks.map((task: any) => (
        <TableRow key={task.id} className="kanap-phase-task-row">
          <TableCell colSpan={2} />
          <TableCell>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '8px', minWidth: 0, pl: '8px' }}>
              <TextTooltip asChild title={task.title}>
                <Box
                  component="a"
                  href={`/portfolio/tasks/${task.item_number ? formatItemRef('task', task.item_number) : task.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  sx={(theme) => ({
                    flex: '1 1 auto',
                    minWidth: 0,
                    fontSize: 13,
                    color: theme.palette.kanap.text.primary,
                    cursor: 'pointer',
                    textDecoration: 'none',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    '&:hover': { textDecoration: 'underline' },
                  })}
                >
                  {task.title}
                </Box>
              </TextTooltip>
              <AssigneeName name={task.assignee_name || null} />
            </Box>
          </TableCell>
          <TableCell>
            <CompactPhaseDateField
              valueYmd={task.start_date || ''}
              locale={locale}
              disabled={!canManage}
              onChangeYmd={(value) => onTaskUpdate(task.id, { start_date: value || null })}
            />
          </TableCell>
          <TableCell>
            <CompactPhaseDateField
              valueYmd={task.due_date || ''}
              locale={locale}
              disabled={!canManage}
              onChangeYmd={(value) => onTaskUpdate(task.id, { due_date: value || null })}
            />
          </TableCell>
          <TableCell>
            <Select
              size="small"
              value={task.status || 'open'}
              fullWidth
              variant="standard"
              disabled={!canManage}
              renderValue={(value) => <TaskStatusValue status={String(value)} />}
              onChange={(event) => onTaskUpdate(task.id, { status: String(event.target.value) })}
              sx={[tableCellTextFieldSx, statusSelectSx]}
            >
              {getTaskStatusOptions(t).map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  <TaskStatusValue status={option.value} />
                </MenuItem>
              ))}
            </Select>
          </TableCell>
          <TableCell colSpan={2} />
        </TableRow>
      ))}
    </>
  );
}

export default function ProjectTimelineTab({
  canManage,
  form,
  projectId,
  onError,
  onNavigateToTask,
  onRefetch,
  onSetForm,
  onUpdate,
}: ProjectTimelineTabProps) {
  const { t } = useTranslation(['portfolio', 'common', 'errors']);
  const dialogs = useKanapDialogs();
  const locale = useLocale();
  const { hasLevel } = useAuth();
  const [phaseTemplates, setPhaseTemplates] = React.useState<any[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = React.useState('');
  const [replaceConfirmOpen, setReplaceConfirmOpen] = React.useState(false);
  const [expandedPhases, setExpandedPhases] = React.useState<Set<string>>(() => new Set());
  const [linkDialogPhase, setLinkDialogPhase] = React.useState<any | null>(null);
  const [linkTaskValue, setLinkTaskValue] = React.useState<any | null>(null);
  const linkTaskInputRef = React.useRef<HTMLInputElement | null>(null);
  /** The name of the milestone being edited, as it was when its field took the focus. */
  const savedMilestoneName = React.useRef('');

  React.useEffect(() => {
    api.get('/portfolio/phase-templates')
      .then((res) => {
        setPhaseTemplates(Array.isArray(res.data) ? res.data : []);
      })
      .catch(() => {});
  }, []);

  const { data: projectTasks = [], refetch: refetchTasks } = useQuery({
    queryKey: ['project-tasks', projectId],
    queryFn: async () => {
      const res = await api.get<any[]>(`/portfolio/projects/${projectId}/tasks`);
      return res.data;
    },
    enabled: !!projectId,
  });

  const doneGuard = useDoneRequiresTime();

  const tasksByPhase = React.useMemo(() => {
    const map = new Map<string, any[]>();
    (projectTasks || []).forEach((task: any) => {
      if (!task.phase_id) return;
      const list = map.get(task.phase_id) || [];
      list.push(task);
      map.set(task.phase_id, list);
    });
    return map;
  }, [projectTasks]);

  const sortedPhases = React.useMemo(
    () => [...(form?.phases || [])].sort((a: any, b: any) => a.sequence - b.sequence),
    [form?.phases],
  );

  const todayYmd = React.useMemo(() => localTodayYmd(), []);

  const projectDates = React.useMemo(() => ({
    planned_start: form?.planned_start, planned_end: form?.planned_end,
  }), [form?.planned_start, form?.planned_end]);
  const anomaliesByPhase = React.useMemo(() => {
    const map = new Map<string, PhaseAnomaly[]>();
    sortedPhases.forEach((phase: any) => {
      map.set(phase.id, computePhaseAnomalies(phase, tasksByPhase.get(phase.id) || [], todayYmd, projectDates));
    });
    return map;
  }, [sortedPhases, tasksByPhase, todayYmd, projectDates]);

  const milestonesOutside = React.useMemo(() => {
    const ends = new Map<string, string>(sortedPhases.map((phase: any) => [phase.id, phase.planned_end]));
    return new Set((form?.milestones || [])
      .filter((m: any) => outsideProjectDates(projectDates, m.target_date || ends.get(m.phase_id)))
      .map((m: any) => m.id));
  }, [form?.milestones, sortedPhases, projectDates]);

  // The name takes the width of the longest name of its table (see timelineColumns.ts), measured on
  // the text as it is typed; the frame's width decides what gives way when they do not fit.
  const theme = useTheme();
  const fontsLoaded = useFontsLoaded();
  const [phaseFrameRef, phaseFrame] = useElementWidth();
  const [milestoneFrameRef, milestoneFrame] = useElementWidth();
  const bodyFont = `400 13px ${theme.typography.fontFamily}`;
  const headFont = `500 12px ${theme.typography.fontFamily}`;
  // The fields show tabular figures: the measurer counts each digit as wide as a zero.
  const measureBody = textMeasurer(bodyFont, 13);
  const measureHead = textMeasurer(headFont, 12);
  const phaseColumns = React.useMemo(() => {
    const name = Math.max(0, ...sortedPhases.map((phase: any) => measureBody(phase.name || '')
      + ((anomaliesByPhase.get(phase.id)?.length ?? 0) > 0 ? ANOMALY_ICON_WIDTH : 0)));
    return fitNameColumns({ fixed: fixedWidth(PHASE_COLUMNS), name: name + PHASE_NAME_CHROME, frame: phaseFrame });
    // The fonts' loading measures the names again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortedPhases, anomaliesByPhase, measureBody, phaseFrame, fontsLoaded]);
  // A phase name being typed is measured as saved while its field is empty: the milestones' phase
  // column keeps its width.
  const savedPhaseNames = React.useRef(new Map<string, string>());
  const rememberPhaseName = React.useCallback((phaseId: string, name: string) => {
    savedPhaseNames.current.set(phaseId, name);
  }, []);
  const phaseShownName = React.useCallback((phase: any) => (
    String(phase?.name ?? '').trim() ? phase.name : (savedPhaseNames.current.get(phase?.id) ?? '')
  ), []);
  const milestonePhaseText = React.useCallback((milestone: any) => {
    const phase = (form?.phases || []).find((candidate: any) => candidate.id === milestone.phase_id);
    return phase ? phaseShownName(phase) || '—' : '—';
  }, [form?.phases, phaseShownName]);
  const milestoneColumns = React.useMemo(() => {
    const milestones = form?.milestones || [];
    const name = Math.max(0, ...milestones.map((milestone: any) => measureBody(milestone.name || '')
      + (milestonesOutside.has(milestone.id) ? ANOMALY_ICON_WIDTH : 0)));
    const phase = Math.max(0, ...milestones.map((milestone: any) => measureBody(milestonePhaseText(milestone))));
    return fitNameColumns({
      fixed: fixedWidth(MILESTONE_COLUMNS),
      name: name + MILESTONE_NAME_CHROME,
      phase: phase + PHASE_TEXT_CHROME,
      phaseMin: measureHead(t('workspace.project.fields.phase')) + PHASE_TEXT_CHROME,
      frame: milestoneFrame,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form?.milestones, milestonesOutside, milestonePhaseText, measureBody, measureHead, milestoneFrame, fontsLoaded, t]);

  const phaseNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    (form?.phases || []).forEach((phase: any) => map.set(phase.id, phase.name));
    return map;
  }, [form?.phases]);

  const linkTaskOptions = React.useMemo(
    () => (projectTasks || []).filter((task: any) => task.phase_id !== linkDialogPhase?.id),
    [projectTasks, linkDialogPhase],
  );

  const allExpanded = sortedPhases.length > 0 && sortedPhases.every((phase: any) => expandedPhases.has(phase.id));

  const toggleExpandAll = React.useCallback(() => {
    setExpandedPhases((prev) => {
      const everyExpanded = sortedPhases.length > 0 && sortedPhases.every((phase: any) => prev.has(phase.id));
      return everyExpanded ? new Set<string>() : new Set<string>(sortedPhases.map((phase: any) => phase.id));
    });
  }, [sortedPhases]);

  const toggleExpandPhase = React.useCallback((phaseId: string) => {
    setExpandedPhases((prev) => {
      const next = new Set(prev);
      if (next.has(phaseId)) next.delete(phaseId);
      else next.add(phaseId);
      return next;
    });
  }, []);

  const applyTaskUpdate = React.useCallback(async (taskId: string, patch: Record<string, any>) => {
    try {
      await api.patch(`/portfolio/projects/${projectId}/tasks/${taskId}`, patch);
      await refetchTasks();
    } catch (error: any) {
      onError(
        getApiErrorMessage(error, t, t('workspace.project.timeline.messages.updateTaskFailed', { defaultValue: 'Failed to update task.' })),
      );
    }
  }, [projectId, refetchTasks, onError, t]);

  // "Done" on a project task requires logged time: intercept and open the Log Time dialog.
  const handleTaskUpdate = React.useCallback((taskId: string, patch: Record<string, any>) => {
    void doneGuard.runWithGuard({
      taskId,
      projectId,
      isProjectTask: true,
      nextStatus: patch.status,
      apply: () => applyTaskUpdate(taskId, patch),
    });
  }, [doneGuard.runWithGuard, projectId, applyTaskUpdate]);

  const handleConfirmLinkTask = React.useCallback(async () => {
    if (!linkDialogPhase || !linkTaskValue) return;
    const targetPhaseId = linkDialogPhase.id;
    await handleTaskUpdate(linkTaskValue.id, { phase_id: targetPhaseId });
    setExpandedPhases((prev) => new Set(prev).add(targetPhaseId));
    setLinkDialogPhase(null);
    setLinkTaskValue(null);
  }, [linkDialogPhase, linkTaskValue, handleTaskUpdate]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handlePhaseDragEnd = React.useCallback(async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const sortedPhases = [...(form?.phases || [])].sort((a: any, b: any) => a.sequence - b.sequence);
    const oldIndex = sortedPhases.findIndex((phase: any) => phase.id === active.id);
    const newIndex = sortedPhases.findIndex((phase: any) => phase.id === over.id);

    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = arrayMove(sortedPhases, oldIndex, newIndex).map((phase: any, index: number) => ({
      ...phase,
      sequence: index,
    }));
    onSetForm((prev: any) => ({ ...prev, phases: reordered }));

    try {
      await api.post(`/portfolio/projects/${projectId}/phases/reorder`, {
        phase_ids: reordered.map((phase: any) => phase.id),
      });
    } catch (error: any) {
      await onRefetch();
      onError(
        getApiErrorMessage(error, t, t('workspace.project.timeline.messages.reorderPhasesFailed')),
      );
    }
  }, [form?.phases, onError, onRefetch, onSetForm, projectId, t]);

  const baselineEndDisplay = formatCompactVariance(getDateVariance(form?.planned_end, form?.baseline_end_date));
  const hasBaseline = !!(form?.baseline_start_date || form?.baseline_end_date);
  // The dates the roadmap computes for this project, asked only of whoever reads the planning and
  // the projects, for a project in a status the roadmap reads; none when it is not computed.
  const projectRef = form?.item_number ? formatItemRef('project', form.item_number) : null;
  const readsRoadmap = !!projectRef && hasLevel('portfolio_planning', 'reader') && hasLevel('portfolio_projects', 'reader')
    && ROADMAP_STATUSES.includes(form?.status);
  const { data: roadmap } = useRoadmap(readsRoadmap);
  const onRoadmap = readsRoadmap ? roadmap?.projects.find((p) => p.id === projectId || p.ref === projectRef) : undefined;
  const roadmapRow = onRoadmap?.start ? onRoadmap : null;
  const roadmapEndDisplay = roadmapRow ? formatCompactVariance(getDateVariance(roadmapRow.end, form?.planned_end)) : null;
  const showVariance = hasBaseline || !!roadmapRow;
  const varianceCell = (display: { days: number; tone: 'late' | 'early' } | null) => (
    <TableCell className="kanap-tl-variance">
      {display && (
        <Box component="span" className={display.tone === 'late' ? 'kanap-bl-late' : 'kanap-bl-early'}>
          {t(display.tone === 'late' ? 'workspace.project.timeline.summary.varianceLate' : 'workspace.project.timeline.summary.varianceEarly', { days: display.days })}
        </Box>
      )}
    </TableCell>
  );

  return (
    <Stack spacing={3}>
      <Box className="kanap-section" sx={sectionSx}>
        <Box className="kanap-section-head" sx={sectionHeadSx}>
          <Typography className="kanap-section-title" sx={sectionTitleSx}>
            {t('workspace.project.timeline.sections.planning')}
          </Typography>
        </Box>
        <ProjectScheduleStrip form={form} />
        <Box
          className="kanap-schedule-fields"
          sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 180px))', columnGap: '16px' }}
        >
          {SCHEDULE_FIELDS.map(({ field, label, patch }) => (
            <PropertyRow key={field} label={t(label)}>
              <DateEUField
                label={t(label)}
                hideLabel
                valueYmd={form?.[field] || ''}
                onChangeYmd={(value) => onUpdate(patch(value))}
                disabled={!canManage}
                size="small"
              />
            </PropertyRow>
          ))}
        </Box>
      </Box>

      <Divider />
      {(form?.phases?.length || 0) === 0 ? (
        <Box className="kanap-section" sx={sectionSx}>
          <Box className="kanap-section-head" sx={sectionHeadSx}>
            <Typography className="kanap-section-title" sx={sectionTitleSx}>
              {t('workspace.project.timeline.sections.phases')}
            </Typography>
          </Box>
          <Stack direction="row" spacing={2} alignItems="center">
            <Select
              value={selectedTemplateId}
              onChange={(event) => setSelectedTemplateId(event.target.value)}
              displayEmpty
              size="small"
              sx={{ minWidth: 250 }}
            >
              <MenuItem value="" disabled>{t('workspace.project.timeline.states.selectTemplate')}</MenuItem>
              {phaseTemplates.map((template) => (
                <MenuItem key={template.id} value={template.id}>{template.name}</MenuItem>
              ))}
            </Select>
            <Button
              variant="contained"
              disabled={!selectedTemplateId || !canManage}
              onClick={async () => {
                if (!selectedTemplateId) return;
                try {
                  await api.post(`/portfolio/projects/${projectId}/apply-template`, { template_id: selectedTemplateId });
                  await onRefetch();
                  setSelectedTemplateId('');
                } catch (error: any) {
                  onError(
                    getApiErrorMessage(error, t, t('workspace.project.timeline.messages.applyTemplateFailed')),
                  );
                }
              }}
            >
              {t('workspace.project.timeline.actions.applyTemplate')}
            </Button>
          </Stack>
        </Box>
      ) : (
        <Box className="kanap-section" sx={sectionSx}>
          <Box className="kanap-section-head" sx={sectionHeadSx}>
            <Typography className="kanap-section-title" sx={sectionTitleSx}>
              {t('workspace.project.timeline.sections.phases')}
            </Typography>
            <Stack direction="row" spacing={1}>
              <Button
                size="small"
                startIcon={<AddIcon />}
                disabled={!canManage}
                onClick={async () => {
                  try {
                    await api.post(`/portfolio/projects/${projectId}/phases`, {
                      name: t('workspace.project.timeline.defaults.newPhase'),
                    });
                    await onRefetch();
                  } catch (error: any) {
                    onError(
                      getApiErrorMessage(error, t, t('workspace.project.timeline.messages.addPhaseFailed')),
                    );
                  }
                }}
              >
                {t('workspace.project.timeline.actions.addPhase')}
              </Button>
              <Button
                size="small"
                color="warning"
                disabled={!canManage}
                onClick={() => setReplaceConfirmOpen(true)}
              >
                {t('workspace.project.timeline.actions.replaceWithTemplate')}
              </Button>
            </Stack>
          </Box>
          <ProjectTimeline
            projectId={projectId}
            phases={(form?.phases || []).map((phase: any) => ({
              id: phase.id,
              name: phase.name,
              planned_start: phase.planned_start,
              planned_end: phase.planned_end,
              status: phase.status || 'pending',
              sequence: phase.sequence,
            }))}
            milestones={form?.milestones || []}
            onUpdate={onRefetch}
            canManage={canManage}
            tableView={(
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handlePhaseDragEnd}
              >
                <Box ref={phaseFrameRef} className="kanap-table-frame" sx={tableFrameSx}>
                <Table className="kanap-phases-table" size="small" sx={phaseTableSx} style={{ width: phaseColumns.width }}>
                  <TableHead>
                    <TableRow>
                      <TableCell style={{ width: PHASE_COLUMNS.index }}>#</TableCell>
                      <TableCell style={{ width: PHASE_COLUMNS.expand }}>
                        <Tooltip
                          title={allExpanded
                            ? t('workspace.project.timeline.actions.collapseAll', { defaultValue: 'Collapse all' })
                            : t('workspace.project.timeline.actions.expandAll', { defaultValue: 'Expand all' })}
                        >
                          <IconButton
                            size="small"
                            aria-label={allExpanded
                              ? t('workspace.project.timeline.actions.collapseAll', { defaultValue: 'Collapse all' })
                              : t('workspace.project.timeline.actions.expandAll', { defaultValue: 'Expand all' })}
                            onClick={toggleExpandAll}
                            sx={{ p: '2px' }}
                          >
                            {allExpanded ? <UnfoldLessIcon sx={{ fontSize: 18 }} /> : <UnfoldMoreIcon sx={{ fontSize: 18 }} />}
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                      <TableCell style={{ width: phaseColumns.name }}>{t('workspace.project.timeline.fields.name')}</TableCell>
                      <TableCell style={{ width: PHASE_COLUMNS.start }}>{t('workspace.project.timeline.fields.start')}</TableCell>
                      <TableCell style={{ width: PHASE_COLUMNS.end }}>{t('workspace.project.timeline.fields.end')}</TableCell>
                      <TableCell style={{ width: PHASE_COLUMNS.status }}>{t('workspace.project.fields.status')}</TableCell>
                      <TableCell sx={{ textAlign: 'center' }} style={{ width: PHASE_COLUMNS.milestone }}>
                        {t('workspace.project.timeline.fields.milestone')}
                      </TableCell>
                      <TableCell style={{ width: PHASE_COLUMNS.actions }} />
                    </TableRow>
                  </TableHead>
                  <SortableContext
                    items={sortedPhases.map((phase: any) => phase.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    <TableBody>
                      {sortedPhases.map((phase: any, index: number) => (
                        <SortablePhaseRow
                          key={phase.id}
                          canManage={canManage}
                          milestones={form?.milestones || []}
                          onError={onError}
                          onNavigateToTask={onNavigateToTask}
                          onRefetch={onRefetch}
                          onSetForm={onSetForm}
                          phase={phase}
                          projectId={projectId}
                          index={index}
                          tasks={tasksByPhase.get(phase.id) || []}
                          expanded={expandedPhases.has(phase.id)}
                          onToggleExpand={() => toggleExpandPhase(phase.id)}
                          onTaskUpdate={handleTaskUpdate}
                          anomalies={anomaliesByPhase.get(phase.id) || []}
                          onLinkExistingTask={() => { setLinkTaskValue(null); setLinkDialogPhase(phase); }}
                          onNameFocus={rememberPhaseName}
                        />
                      ))}
                    </TableBody>
                  </SortableContext>
                </Table>
                </Box>
              </DndContext>
            )}
          />
        </Box>
      )}

      <Divider />
      <Box className="kanap-section" sx={sectionSx}>
        <Box className="kanap-section-head" sx={sectionHeadSx}>
          <Typography className="kanap-section-title" sx={sectionTitleSx}>
            {t('workspace.project.timeline.sections.milestones')}
          </Typography>
          <Button
            className="kanap-link-teal"
            sx={linkTealButtonSx}
            disabled={!canManage}
            onClick={async () => {
              try {
                await api.post(`/portfolio/projects/${projectId}/milestones`, {
                  name: t('workspace.project.timeline.defaults.newMilestone'),
                });
                await onRefetch();
              } catch (error: any) {
                onError(
                  getApiErrorMessage(error, t, t('workspace.project.timeline.messages.addMilestoneFailed')),
                );
              }
            }}
          >
            {`+ ${t('workspace.project.timeline.actions.addMilestone')}`}
          </Button>
        </Box>
        {(form?.milestones?.length || 0) === 0 ? (
          <Typography className="kanap-empty-state" sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.tertiary, m: 0 })}>
            {t('workspace.project.timeline.states.noMilestones')}
          </Typography>
        ) : (
          <Box ref={milestoneFrameRef} className="kanap-table-frame" sx={tableFrameSx}>
          <Table className="kanap-milestones-table" size="small" sx={milestoneTableSx} style={{ width: milestoneColumns.width }}>
            <TableHead>
              <TableRow>
                <TableCell style={{ width: milestoneColumns.name }}>{t('workspace.project.timeline.fields.name')}</TableCell>
                <TableCell style={{ width: milestoneColumns.phase ?? undefined }}>{t('workspace.project.fields.phase')}</TableCell>
                <TableCell style={{ width: MILESTONE_COLUMNS.targetDate }}>{t('workspace.project.timeline.fields.targetDate')}</TableCell>
                <TableCell style={{ width: MILESTONE_COLUMNS.status }}>{t('workspace.project.fields.status')}</TableCell>
                <TableCell style={{ width: MILESTONE_COLUMNS.actions }} />
              </TableRow>
            </TableHead>
            <TableBody>
              {(form?.milestones || []).map((milestone: any) => {
                const linkedPhase = (form?.phases || []).find((phase: any) => phase.id === milestone.phase_id);
                // A phase cut by a narrow frame is read whole in its tooltip.
                const phaseCut = !!linkedPhase && milestoneColumns.phase != null
                  && measureBody(phaseShownName(linkedPhase)) + PHASE_TEXT_CHROME > milestoneColumns.phase;
                return (
                  <TableRow key={milestone.id}>
                    <TableCell>
                      <TextField
                        size="small"
                        variant="standard"
                        value={milestone.name}
                        InputProps={milestonesOutside.has(milestone.id) ? {
                          endAdornment: (
                            <InputAdornment position="end" sx={{ ml: '4px' }}>
                              <TimelineAnomalyIndicator anomalies={[{ code: 'outside_project_dates', severity: 'warning' }]} />
                            </InputAdornment>
                          ),
                        } : undefined}
                        fullWidth
                        disabled={!canManage}
                        sx={tableCellTextFieldSx}
                        onChange={(event) => {
                          const nextName = event.target.value;
                          onSetForm((prev: any) => ({
                            ...prev,
                            milestones: (prev?.milestones || []).map((current: any) =>
                              current.id === milestone.id ? { ...current, name: nextName } : current
                            ),
                          }));
                        }}
                        onFocus={() => { savedMilestoneName.current = milestone.name; }}
                        onBlur={async () => {
                          // A milestone keeps a name: one emptied takes back the name it had, and nothing is sent.
                          if (!String(milestone.name ?? '').trim()) {
                            const previous = savedMilestoneName.current;
                            onSetForm((prev: any) => ({
                              ...prev,
                              milestones: (prev?.milestones || []).map((current: any) =>
                                current.id === milestone.id ? { ...current, name: previous } : current
                              ),
                            }));
                            return;
                          }
                          try {
                            await api.patch(`/portfolio/projects/${projectId}/milestones/${milestone.id}`, { name: milestone.name });
                            await onRefetch();
                          } catch (error: any) {
                            onError(
                              getApiErrorMessage(error, t, t('workspace.project.timeline.messages.updateMilestoneFailed')),
                            );
                          }
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <Tooltip title={phaseCut ? linkedPhase.name : ''}>
                        <Typography
                          variant="body2"
                          noWrap
                          color={linkedPhase ? 'text.primary' : 'text.secondary'}
                          sx={{ fontSize: 13 }}
                        >
                          {linkedPhase ? linkedPhase.name : '—'}
                        </Typography>
                      </Tooltip>
                    </TableCell>
                    <TableCell>
                      <DateEUField
                        valueYmd={milestone.target_date || ''}
                        label={t('workspace.project.timeline.fields.targetDate')}
                        hideLabel
                        textFieldSx={[tableCellTextFieldSx, {
                          '& .MuiInputBase-input': { minWidth: 0 },
                          '& .MuiInputAdornment-root': { ml: 0 },
                          '& .MuiButtonBase-root': { p: '2px' },
                          '& .MuiButtonBase-root .MuiSvgIcon-root': { fontSize: 16 },
                        }]}
                        disabled={!canManage || !!linkedPhase}
                        onChangeYmd={async (value) => {
                          onSetForm((prev: any) => ({
                            ...prev,
                            milestones: (prev?.milestones || []).map((current: any) =>
                              current.id === milestone.id ? { ...current, target_date: value } : current
                            ),
                          }));
                          try {
                            await api.patch(`/portfolio/projects/${projectId}/milestones/${milestone.id}`, { target_date: value || null });
                            await onRefetch();
                          } catch (error: any) {
                            onError(
                              getApiErrorMessage(error, t, t('workspace.project.timeline.messages.updateMilestoneFailed')),
                            );
                          }
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <Select
                        size="small"
                        variant="standard"
                        value={milestone.status || 'pending'}
                        fullWidth
                        disabled={!canManage}
                        sx={tableCellTextFieldSx}
                        onChange={async (event) => {
                          const nextStatus = event.target.value;
                          onSetForm((prev: any) => ({
                            ...prev,
                            milestones: (prev?.milestones || []).map((current: any) =>
                              current.id === milestone.id ? { ...current, status: nextStatus } : current
                            ),
                          }));
                          try {
                            await api.patch(`/portfolio/projects/${projectId}/milestones/${milestone.id}`, { status: nextStatus });
                            await onRefetch();
                          } catch (error: any) {
                            onError(
                              getApiErrorMessage(error, t, t('workspace.project.timeline.messages.updateMilestoneFailed')),
                            );
                          }
                        }}
                      >
                        <MenuItem value="pending">{getMilestoneStatusLabel(t, 'pending')}</MenuItem>
                        <MenuItem value="achieved">{getMilestoneStatusLabel(t, 'achieved')}</MenuItem>
                        <MenuItem value="missed">{getMilestoneStatusLabel(t, 'missed')}</MenuItem>
                      </Select>
                    </TableCell>
                    <TableCell>
                      <TextTooltip asChild title={linkedPhase ? t('workspace.project.timeline.messages.unlinkPhaseMilestoneFirst') : undefined}>
                        <IconButton
                          size="small"
                          disabled={!canManage || !!linkedPhase}
                          aria-label={t('common:buttons.delete')}
                          onClick={async () => {
                            if (!(await dialogs.confirm({
                              message: t('workspace.project.timeline.dialogs.confirmDeleteMilestone'),
                              confirmLabel: t('common:buttons.delete'),
                              intent: 'danger',
                            }))) return;
                            try {
                              await api.delete(`/portfolio/projects/${projectId}/milestones/${milestone.id}`);
                              await onRefetch();
                            } catch (error: any) {
                              onError(
                                getApiErrorMessage(error, t, t('workspace.project.timeline.messages.deleteMilestoneFailed')),
                              );
                            }
                          }}
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </TextTooltip>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          </Box>
        )}
      </Box>

      <Divider />
      <Box className="kanap-section" sx={sectionSx}>
        <Box className="kanap-section-head" sx={sectionHeadSx}>
          <Typography className="kanap-section-title" sx={sectionTitleSx}>
            {t(roadmapRow ? 'workspace.project.timeline.summary.titleWithRoadmap' : 'workspace.project.timeline.summary.title')}
          </Typography>
        </Box>

        <Table className="kanap-timeline-table" size="small" sx={timelineTableSx}>
          <TableHead>
            <TableRow>
              <TableCell />
              <TableCell>{t('workspace.project.timeline.fields.start')}</TableCell>
              <TableCell>{t('workspace.project.timeline.fields.end')}</TableCell>
              {showVariance && <TableCell>{t('workspace.project.timeline.summary.endVariance')}</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            <TableRow>
              <TableCell>
                <Tooltip title={t('workspace.project.timeline.summary.actualTooltip')}>
                  <Box component="span" className="kanap-tl-label">{t('workspace.project.timeline.summary.actual')}</Box>
                </Tooltip>
              </TableCell>
              <TableCell className="kanap-tl-value">
                {formatShortDate(form?.actual_start, locale)}
              </TableCell>
              <TableCell className="kanap-tl-value">
                {formatShortDate(form?.actual_end, locale)}
              </TableCell>
              {showVariance && <TableCell />}
            </TableRow>
            {hasBaseline && (
              <TableRow>
                <TableCell>
                  <Tooltip title={t('workspace.project.timeline.summary.baselineTooltip')}>
                    <Box component="span" className="kanap-tl-label">
                      {/* The launch is the move to In progress: its day, when the project keeps it. */}
                      {form?.actual_start
                        ? t('workspace.project.timeline.summary.baselineOn', { date: formatShortDate(form.actual_start, locale) })
                        : t('workspace.project.timeline.summary.baseline')}
                    </Box>
                  </Tooltip>
                </TableCell>
                <TableCell className="kanap-tl-value">
                  {formatShortDate(form?.baseline_start_date, locale)}
                </TableCell>
                <TableCell className="kanap-tl-value">
                  {formatShortDate(form?.baseline_end_date, locale)}
                </TableCell>
                {varianceCell(baselineEndDisplay)}
              </TableRow>
            )}
            {roadmapRow && projectRef && (
              <TableRow data-row="roadmap">
                <TableCell>
                  <Link component={RouterLink} to={roadmapHref('project', projectRef)} underline="hover" className="kanap-tl-link">
                    {t('workspace.project.timeline.summary.roadmap')}
                  </Link>
                </TableCell>
                <TableCell className="kanap-tl-value">{formatShortDate(roadmapRow.start, locale)}</TableCell>
                <TableCell className="kanap-tl-value">{formatShortDate(roadmapRow.end, locale)}</TableCell>
                {varianceCell(roadmapEndDisplay)}
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Box>

      <KanapDialog
        open={replaceConfirmOpen}
        title={t('workspace.project.timeline.dialogs.replaceAll.title')}
        onClose={() => setReplaceConfirmOpen(false)}
        saveLabel={t('workspace.project.timeline.actions.replaceAll')}
        saveVariant="action-danger"
        saveDisabled={!selectedTemplateId}
        cancelLabel={t('common:buttons.cancel')}
        onSave={async () => {
          if (!selectedTemplateId) return;
          try {
            await api.post(`/portfolio/projects/${projectId}/apply-template`, {
              template_id: selectedTemplateId,
              replace: true,
            });
            await onRefetch();
            setSelectedTemplateId('');
            setReplaceConfirmOpen(false);
          } catch (error: any) {
            onError(
              getApiErrorMessage(error, t, t('workspace.project.timeline.messages.applyTemplateFailed')),
            );
          }
        }}
      >
        <Typography sx={{ fontSize: 13.5, color: 'kanap.text.primary', mb: 2 }}>
          {t('workspace.project.timeline.dialogs.replaceAll.description')}
        </Typography>
        <Select
          value={selectedTemplateId}
          onChange={(event) => setSelectedTemplateId(event.target.value)}
          displayEmpty
          fullWidth
          size="small"
        >
          <MenuItem value="" disabled>{t('workspace.project.timeline.states.selectTemplate')}</MenuItem>
          {phaseTemplates.map((template) => (
            <MenuItem key={template.id} value={template.id}>{template.name}</MenuItem>
          ))}
        </Select>
      </KanapDialog>

      <KanapDialog
        open={Boolean(linkDialogPhase)}
        title={t('workspace.project.timeline.dialogs.linkTask.title', { defaultValue: 'Link an existing task' })}
        onClose={() => setLinkDialogPhase(null)}
        onSave={handleConfirmLinkTask}
        saveLabel={t('workspace.project.timeline.actions.link', { defaultValue: 'Link' })}
        saveDisabled={!linkTaskValue}
        initialFocusRef={linkTaskInputRef}
      >
        <Typography sx={{ fontSize: 13.5, color: 'kanap.text.primary', mb: 2 }}>
          {t('workspace.project.timeline.dialogs.linkTask.description', {
            phase: linkDialogPhase?.name || '',
            defaultValue: 'Attach an existing project task to phase "{{phase}}".',
          })}
        </Typography>
        <Autocomplete
          options={linkTaskOptions}
          value={linkTaskValue}
          onChange={(_, value) => setLinkTaskValue(value)}
          getOptionLabel={(option) => option?.title || ''}
          isOptionEqualToValue={(option, value) => option.id === value?.id}
          renderOption={(props, option) => {
            const { key, ...optionProps } = props as any;
            return (
            <Box
              component="li"
              key={key ?? option.id}
              {...optionProps}
              sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start !important', gap: '2px' }}
            >
              <Box sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.primary })}>{option.title}</Box>
              <Box sx={(theme) => ({ fontSize: 11, color: theme.palette.kanap.text.tertiary })}>
                {option.phase_id
                  ? t('workspace.project.timeline.dialogs.linkTask.currentPhase', {
                    phase: phaseNameById.get(option.phase_id) || '—',
                    defaultValue: 'Phase: {{phase}}',
                  })
                  : t('workspace.project.timeline.dialogs.linkTask.noPhase', { defaultValue: 'No phase' })}
              </Box>
            </Box>
            );
          }}
          renderInput={(params) => (
            <TextField
              {...params}
              size="small"
              inputRef={linkTaskInputRef}
              placeholder={t('workspace.project.timeline.dialogs.linkTask.placeholder', { defaultValue: 'Search tasks' })}
            />
          )}
          noOptionsText={t('workspace.project.timeline.dialogs.linkTask.empty', { defaultValue: 'No tasks available' })}
        />
      </KanapDialog>

      {doneGuard.dialog}
    </Stack>
  );
}
