import React from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Divider,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import api from '../../api';
import { useTaskNav } from '../../hooks/useTaskNav';
import { useRecordTab } from '../../hooks/useRecordTab';
import { useLeaveGuard } from '../../hooks/leaveGuard';
import { useUnloadGuard } from '../../hooks/useUnloadGuard';
import { useClassificationDefaults } from '../../hooks/useClassificationDefaults';
import { useLocalizedTaskTypes } from '../../hooks/useLocalizedTaskTypes';
import { useAuth } from '../../auth/AuthContext';
import TaskActivity from './components/TaskActivity';
import TaskAttachments, { TaskAttachment } from './components/TaskAttachments';
import { useRecordSaveStatus } from '../../hooks/useRecordSaveStatus';
import TaskDetailHeader from './components/TaskDetailHeader';
import TaskPropertiesDrawer from './components/TaskPropertiesDrawer';
import { taskDetailTokens, type PriorityLevel } from './theme/taskDetailTokens';
import { RelatedObjectType } from '../../components/fields/RelatedObjectSelect';
import RecordNotFound from '../../components/workspace/RecordNotFound';
import type { ForbiddenState } from '../../components/ProtectedRoute';
import { useRecentlyViewed } from '../workspace/hooks/useRecentlyViewed';
import { useDoneRequiresTime } from './hooks/useDoneRequiresTime';
import { budgetLineLabel, type BudgetLineLabel } from '../../components/finance/budgetLineLabel';
import { budgetLineDetailQuery } from '../../hooks/budgetItemDetailQuery';
import { buildItemPath, formatItemRef } from '../../utils/item-ref';
import useRecordEditorKey from '../../components/workspace/useRecordEditorKey';
import { buildInlineImageUrl, resolveInlineImageTenantSlug } from '../../utils/inlineImageUrls';
import ConvertToRequestDialog from './components/ConvertToRequestDialog';
import { RECORD_HISTORY_TAB_KEY } from '../../components/history/recordHistoryTabKey';
import { WorkspaceTabBoundary, retryableLazy } from '../../components/workspace/WorkspaceTabBoundary';
import { CreationActions, CreationPreview, useCreationReturn, useRecordCreation, useTitleCreation } from '../../components/workspace/creation';
import { isCreationWriting } from '../../components/workspace/creation/CreationActions';
import { followCreationFields, useCreationFieldFocus } from '../../components/workspace/creation/creationFieldFocus';
import { ResizablePropertiesPanel } from '../../components/workspace/PanelResizeHandle';
import { TASK_STATUS_OPTIONS } from './task.constants';
import type { TaskStatus } from './task.constants';
import { useTranslation } from 'react-i18next';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { useTenant } from '../../tenant/TenantContext';
import { usePageTitle } from '../../tenant/workspaceTitle';
import { unsavedConfirm, useKanapDialogs } from '../../components/design';
import {
  buildOriginPath,
  buildTaskBreadcrumbs,
  originAddressIsUuid,
  originMatchesParent,
  parseTaskOrigin,
  remapProjectListContext,
  withOriginAddress,
  type RelatedKind,
  type TaskParent,
} from './taskWorkspaceOrigin';
import {
  entityTasksEndpoint,
  entityTasksQueryKey,
  filterEntityTasks,
  navFromTaskList,
  parseEntityTaskListFilters,
} from './entityTaskList';

interface TaskData {
  id: string;
  item_number: number | null;
  title: string | null;
  description: string | null;
  status: TaskStatus;
  task_type_id: string | null;
  task_type_name: string | null;
  /** The shipped type it started as, null for a tenant's own type. */
  task_type_code?: string | null;
  priority_level: 'blocker' | 'high' | 'normal' | 'low' | 'optional';
  priority_score: number;
  start_date: string | null;
  due_date: string | null;
  assignee_user_id: string | null;
  assignee_name: string | null;
  creator_id: string | null;
  creator_name: string | null;
  /** Creation author resolved from the audit trail. */
  created_by_name?: string | null;
  owner_ids: string[];
  viewer_ids: string[];
  labels: string[];
  /** Null, with `applications`, for a person who does not read applications: the field is not shown. */
  application_ids: string[] | null;
  /** Null, with `assets`, for a person who does not read the infrastructure. */
  asset_ids: string[] | null;
  applications?: Array<{ id: string; name?: string | null; sequential_id?: string | null }> | null;
  assets?: Array<{ id: string; name?: string | null; asset_reference?: string | null; hostname?: string | null }> | null;
  related_object_type: 'spend_item' | 'contract' | 'project' | 'incident' | null;
  related_object_id: string | null;
  related_object_name: string | null;
  /** A project task's project number, for the project's address (`PRJ-3`); null when the project is not read. */
  project_item_number?: number | null;
  /** A project task: whether the reader may contribute to the project, as the task's routes check it. */
  can_contribute?: boolean;
  /** The task names a budget line the person cannot read: `related_object_name` is its reference alone, without a link. */
  related_object_hidden?: boolean;
  /** A contract outside the access: it has no reference, the screen shows "Contract outside your access". */
  related_object_hidden_kind?: 'contract' | null;
  phase_id: string | null;
  phase_name: string | null;
  // Classification fields
  source_id: string | null;
  source_name: string | null;
  category_id: string | null;
  category_name: string | null;
  stream_id: string | null;
  stream_name: string | null;
  company_id: string | null;
  company_name: string | null;
  converted_request_id?: string | null;
  converted_request_item_number?: number | null;
  /** Converted into a request the person does not read: neither its id nor its number. */
  converted_request_hidden?: true;
  created_at: string;
  updated_at: string;
}

/** The record a task was opened from, as read: its uuid, its reference and the name the breadcrumb shows. */
type OriginRecord = { id: string | null; reference: string | null; name: string | null };

type NumberedRecord = { id?: string | null; item_number?: number | null };

/** Reads the origin record by its address value: every read route takes the reference and the uuid. */
async function fetchOriginRecord(kind: RelatedKind, address: string): Promise<OriginRecord> {
  switch (kind) {
    case 'project': {
      const { data } = await api.get<NumberedRecord & { name?: string | null }>(`/portfolio/projects/${address}`);
      return { id: data?.id ?? null, reference: data?.item_number ? formatItemRef('project', data.item_number) : null, name: data?.name?.trim() || null };
    }
    case 'spend_item': {
      const { data } = await api.get<NumberedRecord & BudgetLineLabel>(`/budget-lines/${address}`);
      return { id: data?.id ?? null, reference: data?.item_number ? formatItemRef('budget', data.item_number) : null, name: budgetLineLabel(data ?? {}) };
    }
    case 'contract': {
      const { data } = await api.get<NumberedRecord & { name?: string | null }>(`/contracts/${address}`);
      return { id: data?.id ?? null, reference: data?.item_number ? formatItemRef('contract', data.item_number) : null, name: formatContractName(data?.item_number, data?.name) };
    }
    case 'incident': {
      const { data } = await api.get<NumberedRecord & { title?: string | null }>(`/incidents/${address}`);
      return { id: data?.id ?? null, reference: data?.item_number ? formatItemRef('incident', data.item_number) : null, name: formatIncidentName(data?.item_number, data?.title) };
    }
  }
}

/** The reference a contract or an incident task's related name starts with (`CTR-2 · Name`, `INC-3`). */
function referenceInRelatedName(type: 'contract' | 'incident', name: string | null | undefined): string | null {
  const prefix = type === 'contract' ? 'CTR' : 'INC';
  return (name || '').match(new RegExp(`^${prefix}-\\d+(?= · |$)`))?.[0] ?? null;
}

// Same shape as the backend's related_object_name for incident tasks ("INC-12 · title").
function formatIncidentName(itemNumber: number | null | undefined, title: string | null | undefined): string | null {
  const name = (title || '').trim();
  if (!itemNumber) return name || null;
  const ref = formatItemRef('incident', itemNumber);
  return name ? `${ref} · ${name}` : ref;
}

// Same shape as the backend's related_object_name for contract tasks ("CTR-12 · name").
function formatContractName(itemNumber: number | null | undefined, name: string | null | undefined): string | null {
  const text = (name || '').trim();
  if (!itemNumber) return text || null;
  const ref = formatItemRef('contract', itemNumber);
  return text ? `${ref} · ${text}` : ref;
}

function relatedKindFromType(type: TaskData['related_object_type']): RelatedKind | null {
  if (type === 'project' || type === 'spend_item' || type === 'contract' || type === 'incident') return type;
  return null;
}

function taskMatchesRoute(task: TaskData | null | undefined, routeId: string): boolean {
  if (!task) return false;
  const raw = String(routeId || '').trim();
  if (!raw) return false;
  if (raw.toLowerCase() === task.id.toLowerCase()) return true;
  if (task.item_number != null && raw === String(task.item_number)) return true;
  if (task.item_number != null && raw.toUpperCase() === formatItemRef('task', task.item_number)) return true;
  return false;
}

const MarkdownEditor = React.lazy(() => import('../../components/MarkdownEditor'));

const TASK_TAB_KEYS = ['overview', RECORD_HISTORY_TAB_KEY] as const;
type TaskTabKey = typeof TASK_TAB_KEYS[number];
const historyTab = retryableLazy(() => import('../../components/history/RecordHistoryTab'));
const HistoryTab = historyTab.Component;

export default function TaskWorkspacePage() {
  const { t } = useTranslation(['portfolio', 'common', 'errors']);
  const dialogs = useKanapDialogs();
  const navigate = useNavigate();
  const location = useLocation();
  const { params, rememberTab } = useRecordTab('task');
  const [searchParams] = useSearchParams();
  const cleanedSearchParams = React.useMemo(() => {
    const next = new URLSearchParams(location.search);
    next.delete('action');
    next.delete('status');
    return next;
  }, [location.search]);
  const queryClient = useQueryClient();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const isCompact = useMediaQuery(theme.breakpoints.down('sm'));
  const { hasLevel, profile } = useAuth();
  const { tenantSlug } = useTenant();
  const { addToRecent } = useRecentlyViewed();
  const inlineImageTenantSlug = resolveInlineImageTenantSlug(tenantSlug, window.location.hostname);

  const id = String(params.id || '');
  const isCreate = id === 'new';
  // The tab is part of the address; an address without one, or with an unknown one, opens Overview.
  const rawTab = String(params.tab || '');
  const activeTab: TaskTabKey = (TASK_TAB_KEYS as readonly string[]).includes(rawTab) ? rawTab as TaskTabKey : 'overview';
  const canManage = hasLevel('tasks', 'member');
  const canDelete = hasLevel('tasks', 'admin');
  const canCreateRequest = hasLevel('portfolio_requests', 'member');
  // A new task has no server row. Null hides the field, as on a task the person cannot read.
  const canReadApplications = hasLevel('applications', 'reader');
  const canReadAssets = hasLevel('infrastructure', 'reader');
  const origin = React.useMemo(() => parseTaskOrigin(cleanedSearchParams), [cleanedSearchParams]);
  const originProjectId = origin.kind === 'project' ? origin.id : null;
  const createSpendItemId = cleanedSearchParams.get('spendItemId');
  const createContractId = cleanedSearchParams.get('contractId');
  const createIncidentId = cleanedSearchParams.get('incidentId');
  const createPhaseId = cleanedSearchParams.get('phaseId');
  // `projectAddress`: the project's address segment, its reference (`PRJ-3`) else its uuid. The
  // project opens on the last tab used there.
  const buildProjectWorkspacePath = React.useCallback((projectAddress: string) => {
    const qs = remapProjectListContext(cleanedSearchParams).toString();
    return `${buildItemPath('project', projectAddress)}${qs ? `?${qs}` : ''}`;
  }, [cleanedSearchParams]);
  const validTaskStatuses = React.useMemo(
    () => new Set<TaskStatus>(TASK_STATUS_OPTIONS.map((option) => option.value)),
    [],
  );
  const [deepLinkStatus, setDeepLinkStatus] = React.useState<TaskStatus | null>(() => {
    const actionParam = searchParams.get('action');
    const statusParam = searchParams.get('status');
    if (actionParam !== 'set_status' || !statusParam) return null;
    return statusParam as TaskStatus;
  });

  React.useEffect(() => {
    const actionParam = searchParams.get('action');
    const statusParam = searchParams.get('status');
    if (actionParam === 'set_status' && statusParam) {
      setDeepLinkStatus(statusParam as TaskStatus);
      return;
    }
    setDeepLinkStatus(null);
  }, [id]);

  // Create mode state for relation (type can be null for standalone tasks)
  const [createRelation, setCreateRelation] = React.useState<{
    type: RelatedObjectType | null;
    id: string | null;
    name: string | null;
  }>({ type: null, id: null, name: null });

  const [title, setTitle] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [form, setForm] = React.useState<Partial<TaskData>>({});
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // Handed over a task whose line or contract the person cannot read: they stay an observer.
  const [stillFollowing, setStillFollowing] = React.useState(false);
  const [initialized, setInitialized] = React.useState(false);
  const dirtyRef = React.useRef(false);
  // The title or the description was typed since the task was read: a later read keeps the text on
  // screen. It outlives "unsaved" (`dirty`), which ends with the save.
  const typedRef = React.useRef(false);
  const createInitKeyRef = React.useRef<string | null>(null);
  const classificationTouchedRef = React.useRef({
    source_id: false,
    category_id: false,
    stream_id: false,
    company_id: false,
  });
  const { status: saveStatus, track } = useRecordSaveStatus(id);
  const sidebarSaveQueueRef = React.useRef<Promise<void>>(Promise.resolve());
  const pendingSidebarPatchCountRef = React.useRef(0);
  const hydratedTaskIdRef = React.useRef<string | null>(null);
  const currentTaskDraftRef = React.useRef<TaskData | null>(null);
  const [descriptionFocusNonce, setDescriptionFocusNonce] = React.useState(0);
  const [commentFocusNonce, setCommentFocusNonce] = React.useState(0);
  // Description autosave
  const [descSaveStatus, setDescSaveStatus] = React.useState<'idle' | 'saving' | 'saved'>('idle');
  const descAutosaveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Bumped when close is cancelled, so the effect below restarts a timer that close had cleared.
  const [descriptionAutosaveNonce, setDescriptionAutosaveNonce] = React.useState(0);
  const savedDescriptionRef = React.useRef('');
  const savedTitleRef = React.useRef('');
  const descSavingRef = React.useRef(false);
  const descSaveRef = React.useRef<Promise<void>>(Promise.resolve());
  // The text on screen, for the saves that end after more typing.
  const titleRef = React.useRef('');
  titleRef.current = title;
  const descriptionRef = React.useRef('');
  descriptionRef.current = description;
  /** Unsaved is a title or a description that differs from what is stored: every other field saves itself. */
  const settleDirty = React.useCallback(() => {
    const unsaved = titleRef.current.trim() !== savedTitleRef.current.trim()
      || descriptionRef.current.trim() !== savedDescriptionRef.current.trim();
    dirtyRef.current = unsaved;
    setDirty(unsaved);
    return unsaved;
  }, []);
  const autoCommentFocusTaskRef = React.useRef<string | null>(null);
  const [isContentScrolled, setIsContentScrolled] = React.useState(false);
  const { data: classificationDefaults, isLoading: classificationDefaultsLoading } = useClassificationDefaults();

  // Set once this task is deleted: the page leaves without loading it again.
  const [deletedId, setDeletedId] = React.useState<string | null>(null);
  const {
    data: task,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ['tasks', id],
    queryFn: async () => {
      const res = await api.get<TaskData>(`/tasks/${id}`);
      return res.data;
    },
    enabled: !!id && !isCreate && deletedId !== id,
    placeholderData: (previousData) => previousData,
  });
  const taskMatchesCurrentRoute = React.useMemo(() => taskMatchesRoute(task, id), [task, id]);
  // The editors are keyed by task: the same key through the move from a legacy address to the reference.
  const editorKey = useRecordEditorKey('tasks', id);
  const isShowingPreviousTask = Boolean(task && !taskMatchesCurrentRoute);
  // A project's task is changed with the project's right too: read only without it.
  const canManageCurrentTask = canManage && !isShowingPreviousTask && task?.can_contribute !== false;
  const canDeleteCurrentTask = canDelete && !isShowingPreviousTask;

  // Track recently viewed
  React.useEffect(() => {
    if (taskMatchesCurrentRoute && task?.id && task?.title) {
      addToRecent('task', task.id, task.title, task.item_number ? `T-${task.item_number}` : undefined);
    }
  }, [taskMatchesCurrentRoute, task?.id, task?.title, task?.item_number, addToRecent]);

  // Browser tab title
  usePageTitle(taskMatchesCurrentRoute && task?.item_number && task?.title ? `T-${task.item_number} ${task.title}` : null);

  // The total through the task's own route, which names the task alone: it answers whoever reads the
  // task, whatever its project (one the person does not read, or the one it just left).
  const { data: totalTimeHours = 0 } = useQuery({
    queryKey: ['task-time-entries-sum', task?.id],
    queryFn: async () => {
      try {
        const res = await api.get<{ total: number }>(`/tasks/${task?.id}/time-entries/sum`);
        return res.data.total;
      } catch {
        return 0;
      }
    },
    enabled: !!id && !isCreate && !!task && !isShowingPreviousTask,
  });

  // "Done" on a project task requires logged time: intercept and open the Log Time dialog.
  const doneGuard = useDoneRequiresTime();

  const [convertToRequestOpen, setConvertToRequestOpen] = React.useState(false);
  const [drawerOpen, setDrawerOpen] = React.useState(() => {
    try {
      const stored = localStorage.getItem('kanap.taskDetail.drawerOpen');
      return stored ? JSON.parse(stored) === true : false;
    } catch { return false; }
  });
  React.useEffect(() => {
    try { localStorage.setItem('kanap.taskDetail.drawerOpen', JSON.stringify(drawerOpen)); } catch {}
  }, [drawerOpen]);
  const [descriptionResetNonce, setDescriptionResetNonce] = React.useState(0);
  const resetClassificationTouched = React.useCallback(() => {
    classificationTouchedRef.current = {
      source_id: false,
      category_id: false,
      stream_id: false,
      company_id: false,
    };
  }, []);
  const buildTaskFormFromTask = React.useCallback((source: TaskData): Partial<TaskData> => ({
    status: source.status,
    task_type_id: source.task_type_id,
    task_type_name: source.task_type_name,
    task_type_code: source.task_type_code,
    priority_level: source.priority_level,
    start_date: source.start_date,
    due_date: source.due_date,
    assignee_user_id: source.assignee_user_id,
    creator_id: source.creator_id,
    phase_id: source.phase_id,
    labels: source.labels,
    viewer_ids: source.viewer_ids,
    // Null stays null: the person does not read that module, and the field is not shown.
    application_ids: source.application_ids === null ? null : source.application_ids || [],
    asset_ids: source.asset_ids === null ? null : source.asset_ids || [],
    applications: source.applications === null ? null : source.applications || [],
    assets: source.assets === null ? null : source.assets || [],
    related_object_type: source.related_object_type,
    related_object_id: source.related_object_id,
    related_object_name: source.related_object_name,
    source_id: source.source_id,
    category_id: source.category_id,
    stream_id: source.stream_id,
    company_id: source.company_id,
  }), []);
  const liveTask = React.useMemo<TaskData | null>(() => (
    task
      ? {
          ...task,
          ...form,
          title,
          description,
        } as TaskData
      : null
  ), [description, form, task, title]);

  const linkedTask = liveTask || task;
  const linkedBudgetId = linkedTask && linkedTask.related_object_type === 'spend_item'
    && !linkedTask.related_object_hidden
    ? linkedTask.related_object_id : null;
  const { data: linkedBudgetLine, isPending: linkedBudgetLinePending } = useQuery({
    ...budgetLineDetailQuery(linkedBudgetId ?? ''),
    enabled: !isCreate && !!linkedBudgetId,
  });
  const displayedTask = React.useMemo(() => linkedTask && linkedBudgetLine && linkedBudgetId === linkedBudgetLine.id
    ? { ...linkedTask, related_object_name: budgetLineLabel(linkedBudgetLine) }
    : linkedTask, [linkedTask, linkedBudgetLine, linkedBudgetId]);

  // The reference of the task's stored record, from the task as read: its project's number, the
  // reference its contract or incident is named by, its budget line's number once the line is read.
  const storedRelatedReference = React.useMemo(() => {
    if (!taskMatchesCurrentRoute || !task?.related_object_id) return null;
    switch (task.related_object_type) {
      case 'project':
        return task.project_item_number ? formatItemRef('project', task.project_item_number) : null;
      case 'contract':
      case 'incident':
        return referenceInRelatedName(task.related_object_type, task.related_object_name);
      case 'spend_item':
        return linkedBudgetLine?.id === task.related_object_id && linkedBudgetLine?.item_number
          ? formatItemRef('budget', linkedBudgetLine.item_number)
          : null;
      default:
        return null;
    }
  }, [linkedBudgetLine, task, taskMatchesCurrentRoute]);
  /** A record's address segment: its reference when it is the task's stored record, else the id given. */
  const relatedAddressOf = React.useCallback((type: RelatedKind, relatedId: string) => (
    storedRelatedReference && task?.related_object_type === type && task.related_object_id
      && relatedId.toLowerCase() === task.related_object_id.toLowerCase()
      ? storedRelatedReference
      : relatedId
  ), [storedRelatedReference, task?.related_object_id, task?.related_object_type]);

  // Attachments
  const attachmentTaskId = !isCreate && task ? task.id : null;
  const { data: attachments = [], refetch: refetchAttachments } = useQuery({
    queryKey: ['task-attachments', attachmentTaskId],
    queryFn: async () => {
      const res = await api.get<TaskAttachment[]>(`/tasks/${attachmentTaskId}/attachments`);
      return res.data;
    },
    enabled: !!attachmentTaskId,
  });

  React.useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  React.useEffect(() => {
    currentTaskDraftRef.current = liveTask;
  }, [liveTask]);

  const breadcrumbParent = React.useMemo<TaskParent>(() => {
    const source = displayedTask;
    const type = relatedKindFromType(source?.related_object_type ?? null);
    const relatedId = source?.related_object_id;
    const relatedName = (source?.related_object_name ?? '').trim();
    // A line the person cannot read has no page to go back to.
    if (!type || !relatedId || !relatedName || source?.related_object_hidden) return null;
    return { type, id: relatedId, name: relatedName, address: relatedAddressOf(type, relatedId) };
  }, [displayedTask, relatedAddressOf]);
  const originMatchesRelated = originMatchesParent(origin, breadcrumbParent);
  // The origin record is read when the task does not name it (opened from another record, moved since,
  // a new task): its uuid for the reads and the creation, its reference for the address, its name.
  // A task's own budget line is known once its detail is read.
  const originRecordQuery = useQuery({
    queryKey: ['task-origin', origin.kind, origin.kind === 'tasks' ? '' : origin.id],
    queryFn: () => fetchOriginRecord(origin.kind as RelatedKind, origin.kind === 'tasks' ? '' : origin.id),
    enabled: origin.kind !== 'tasks'
      && (isCreate || taskMatchesCurrentRoute)
      && !originMatchesRelated
      && !(linkedBudgetId && linkedBudgetLinePending),
  });
  const originRecord = originRecordQuery.data ?? null;
  const fetchedOriginName = originRecord?.name ?? null;
  // The origin's uuid: the address value when it is one, else the task's record or the origin read.
  const originUuid = origin.kind === 'tasks'
    ? null
    : originAddressIsUuid(origin)
      ? origin.id
      : originMatchesRelated && breadcrumbParent ? breadcrumbParent.id : originRecord?.id ?? null;
  // The origin's reference while the address names it by uuid (an address written before).
  const originReference = !originAddressIsUuid(origin)
    ? null
    : originMatchesRelated && breadcrumbParent
      ? (breadcrumbParent.address && breadcrumbParent.address !== breadcrumbParent.id ? breadcrumbParent.address : null)
      : originRecord?.reference ?? null;
  const originPath = React.useMemo(
    () => buildOriginPath(origin, cleanedSearchParams, originReference ?? undefined),
    [origin, cleanedSearchParams, originReference],
  );

  // A legacy address becomes the references through the router, tab, query and hash kept: the task
  // (a uuid, `t-4`, `4`) once read, the record it was opened from (`?projectId=<uuid>`) once its
  // reference is known. The reads are put under the references' entries first, so the page shows them at
  // once and the editors stay mounted (`editorKey`). Back and reload then show the references.
  React.useEffect(() => {
    if (isCreate) return;
    const taskReference = task?.item_number && taskMatchesCurrentRoute ? formatItemRef('task', task.item_number) : null;
    const moveTask = Boolean(taskReference && id !== taskReference);
    const moveOrigin = origin.kind !== 'tasks' && Boolean(originReference && origin.id !== originReference);
    if (!moveTask && !moveOrigin) return;
    if (moveTask && taskReference) queryClient.setQueryData(['tasks', taskReference], task);
    if (moveOrigin && originRecord) queryClient.setQueryData(['task-origin', origin.kind, originReference], originRecord);
    const pathname = moveTask && taskReference
      ? `${buildItemPath('task', taskReference)}${params.tab ? `/${params.tab}` : ''}`
      : location.pathname;
    const search = moveOrigin && originReference
      ? `?${withOriginAddress(new URLSearchParams(location.search), origin.kind as RelatedKind, originReference).toString()}`
      : location.search;
    navigate(`${pathname}${search}${location.hash}`, { replace: true });
  }, [id, isCreate, location.hash, location.pathname, location.search, navigate, origin, originRecord, originReference, params.tab, queryClient, task, taskMatchesCurrentRoute]);
  const breadcrumbOriginName = originMatchesRelated
    ? breadcrumbParent?.name ?? fetchedOriginName
    : (fetchedOriginName || (isCreate ? createRelation.name : null));
  const breadcrumbLabels = React.useMemo(() => ({
    tasks: t('portfolio:workspace.task.navigation.tasks'),
    typeLabel: (kind: RelatedKind) => t(`portfolio:context.${kind}`),
  }), [t]);
  const taskCrumbs = React.useMemo(() => buildTaskBreadcrumbs({
    origin,
    parent: isCreate ? null : breadcrumbParent,
    originName: breadcrumbOriginName,
    originAddress: originReference ?? undefined,
    search: cleanedSearchParams,
    labels: breadcrumbLabels,
  }), [breadcrumbLabels, breadcrumbOriginName, breadcrumbParent, cleanedSearchParams, isCreate, origin, originReference]);

  React.useEffect(() => {
    if (!location.search.includes('action=') && !location.search.includes('status=')) return;
    const next = new URLSearchParams(location.search);
    next.delete('action');
    next.delete('status');
    const qs = next.toString();
    window.history.replaceState({}, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash || ''}`);
  }, [location.pathname, location.search, location.hash]);

  const initialStatus = React.useMemo<TaskStatus | null>(() => {
    if (!task || isShowingPreviousTask || !deepLinkStatus) return null;
    if (!validTaskStatuses.has(deepLinkStatus)) return null;
    if (deepLinkStatus === task.status) return null;
    return deepLinkStatus;
  }, [task, isShowingPreviousTask, deepLinkStatus, validTaskStatuses]);

  const handleUploadAttachment = async (file: File) => {
    if (!task?.id || !canManageCurrentTask) return;
    const formData = new FormData();
    formData.append('file', file);
    await api.post(`/tasks/${task.id}/attachments`, formData);
    refetchAttachments();
  };

  // Upload image for rich text editor, returns the URL to embed
  const handleUploadImage = async (file: File): Promise<string> => {
    if (!task?.id || !canManageCurrentTask) {
      throw new Error(t('portfolio:workspace.task.messages.saveFailed'));
    }
    const formData = new FormData();
    formData.append('file', file);
    formData.append('source_field', 'description');
    const res = await api.post<{ id: string }>(`/tasks/${task.id}/attachments`, formData);
    refetchAttachments();
    return buildInlineImageUrl(`/tasks/attachments/${inlineImageTenantSlug}/${res.data.id}/inline`);
  };

  const handleImportImageUrl = async (sourceUrl: string): Promise<string> => {
    if (!task?.id || !canManageCurrentTask) {
      throw new Error(t('portfolio:workspace.task.messages.saveFailed'));
    }
    const res = await api.post<{ id: string }>(`/tasks/${task.id}/attachments/inline/import`, {
      source_field: 'description',
      source_url: sourceUrl,
    });
    refetchAttachments();
    return buildInlineImageUrl(`/tasks/attachments/${inlineImageTenantSlug}/${res.data.id}/inline`);
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    await api.patch(`/tasks/attachments/${attachmentId}/delete`);
    refetchAttachments();
  };

  // Initialize form from task data
  React.useEffect(() => {
    if (task && taskMatchesCurrentRoute) {
      const taskChanged = hydratedTaskIdRef.current !== task.id;
      if (taskChanged || !typedRef.current) {
        setTitle(task.title || '');
        setDescription(task.description || '');
        savedDescriptionRef.current = task.description || '';
        savedTitleRef.current = task.title || '';
      }
      setForm(buildTaskFormFromTask(task));
      if (taskChanged) {
        typedRef.current = false;
        setDirty(false);
      }
      setInitialized(true);
      resetClassificationTouched();
      hydratedTaskIdRef.current = task.id;
    }
  }, [buildTaskFormFromTask, resetClassificationTouched, task, taskMatchesCurrentRoute]);

  // Fetch task types for default task type
  const { raw: taskTypesData, status: taskTypesStatus } = useLocalizedTaskTypes({ enabled: isCreate });

  // The default type: the shipped "Task", renamed or not (by name for a tenant created before the codes)
  const defaultTaskTypeId = React.useMemo(() => {
    if (!taskTypesData) return null;
    const taskType = taskTypesData.find(t => t.code === 'task' && t.is_active)
      ?? taskTypesData.find(t => t.name === 'Task' && t.is_active);
    return taskType?.id || null;
  }, [taskTypesData]);

  const createContextKey = React.useMemo(() => {
    if (!isCreate || !profile?.id) return null;
    return JSON.stringify({
      profileId: profile.id,
      projectId: originProjectId || '',
      spendItemId: createSpendItemId || '',
      contractId: createContractId || '',
      incidentId: createIncidentId || '',
      phaseId: createPhaseId || '',
    });
  }, [
    isCreate,
    profile?.id,
    originProjectId,
    createSpendItemId,
    createContractId,
    createIncidentId,
    createPhaseId,
  ]);

  // Initialize defaults for create mode (including pre-filled entity from URL params)
  React.useEffect(() => {
    if (!createContextKey || !profile?.id) {
      createInitKeyRef.current = null;
      return;
    }
    if (createInitKeyRef.current === createContextKey) return;
    createInitKeyRef.current = createContextKey;

    setInitialized(false);

    // Seed type and id from the URL. The display name is derived at render from the origin
    // query: seeding the type label here stuck when this effect was cancelled before its read.
    let seedRelation: { type: RelatedObjectType | null; id: string | null; name: string | null } = {
      type: null,
      id: null,
      name: null,
    };
    if (originProjectId) {
      seedRelation = { type: 'project', id: originProjectId, name: null };
    } else if (createSpendItemId) {
      seedRelation = { type: 'spend_item', id: createSpendItemId, name: null };
    } else if (createContractId) {
      seedRelation = { type: 'contract', id: createContractId, name: null };
    } else if (createIncidentId) {
      seedRelation = { type: 'incident', id: createIncidentId, name: null };
    }
    setCreateRelation(seedRelation);
    setDirty(false);
    setError(null);
    setForm({
      status: 'open',
      task_type_id: null,
      priority_level: 'normal',
      assignee_user_id: profile.id,
      creator_id: profile.id,
      start_date: null,
      due_date: null,
      phase_id: createPhaseId || null,
      labels: [],
      viewer_ids: [],
      application_ids: canReadApplications ? [] : null,
      asset_ids: canReadAssets ? [] : null,
      applications: canReadApplications ? [] : null,
      assets: canReadAssets ? [] : null,
    });
    setTitle('');
    setDescription('');
    resetClassificationTouched();
    setInitialized(true);
  }, [
    createContextKey,
    profile?.id,
    originProjectId,
    createSpendItemId,
    createContractId,
    createIncidentId,
    createPhaseId,
    resetClassificationTouched,
    canReadApplications,
    canReadAssets,
  ]);

  // Auto-focus on comment composer disabled — toolbar loads on user click via hideToolbarUntilFocus

  React.useEffect(() => {
    setIsContentScrolled(false);
  }, [id, isCreate]);

  // The project a task is created from: its classification is the new task's.
  const { data: createProject, status: createProjectStatus, error: createProjectError } = useQuery({
    queryKey: ['task-create-project', originProjectId],
    queryFn: async () => (await api.get<{
      source_id?: string | null;
      category_id?: string | null;
      stream_id?: string | null;
      company_id?: string | null;
      /** Whether the reader may contribute to the project, as its task routes check it. */
      can_contribute?: boolean;
    }>(`/portfolio/projects/${originProjectId}`)).data,
    enabled: isCreate && !!originProjectId,
  });

  // The classification a standalone or project task is created with: the project's, else the
  // person's defaults (a default stream only within the category it belongs to).
  const createClassification = React.useMemo(() => {
    const out: Partial<Record<'source_id' | 'category_id' | 'stream_id' | 'company_id', string | null>> = {};
    if (!isCreate || (createRelation.type && createRelation.type !== 'project')) return out;
    const isUnset = (value: unknown) => value === undefined || value === null || value === '';
    if (createRelation.type === 'project' && createProject) {
      out.source_id = createProject.source_id ?? null;
      out.category_id = createProject.category_id ?? null;
      out.stream_id = createProject.stream_id ?? null;
      out.company_id = createProject.company_id ?? null;
    }
    for (const field of ['source_id', 'category_id', 'company_id'] as const) {
      const value = classificationDefaults?.[field] ?? null;
      if (value && isUnset(out[field])) out[field] = value;
    }
    const defaultStreamId = classificationDefaults?.stream_id ?? null;
    if (defaultStreamId && isUnset(out.stream_id)) {
      const currentCategory = out.category_id || null;
      const defaultCategory = classificationDefaults?.category_id ?? null;
      if (!(currentCategory && defaultCategory && currentCategory !== defaultCategory)) out.stream_id = defaultStreamId;
    }
    return out;
  }, [classificationDefaults, createProject, createRelation.type, isCreate]);

  // A title committed before these defaults are read creates the task once they are.
  // The record it is created on, by its uuid once the origin read gives it (the address names it by its
  // reference); a read that gives none leaves the address value, and the server answers.
  const createTargetId = createRelation.type ? (originUuid ?? createRelation.id) : null;
  const createDefaultsReady = isCreate
    && !!profile?.id
    && taskTypesStatus !== 'pending'
    && !classificationDefaultsLoading
    && (!originProjectId || createProjectStatus !== 'pending')
    && (!createRelation.type || !!originUuid || !originRecordQuery.isPending);

  const applyFormPatch = React.useCallback((patch: Record<string, any>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    const nextTouched = { ...classificationTouchedRef.current };
    let touchedChanged = false;
    (['source_id', 'category_id', 'stream_id', 'company_id'] as const).forEach((field) => {
      if (!Object.prototype.hasOwnProperty.call(patch, field)) return;
      nextTouched[field] = true;
      touchedChanged = true;
    });
    if (touchedChanged) {
      classificationTouchedRef.current = nextTouched;
    }
  }, []);

  const waitForSidebarSaves = React.useCallback(async () => {
    await sidebarSaveQueueRef.current;
  }, []);

  /** The task list of the record a task hangs off, and the count its page shows. */
  const refreshRecordTasks = React.useCallback((type: RelatedObjectType, recordId: string | null) => {
    if (!type || !recordId) return;
    void queryClient.invalidateQueries({ queryKey: entityTasksQueryKey(type, recordId) });
    if (type === 'incident') void queryClient.invalidateQueries({ queryKey: ['incident'] });
    if (type === 'project') void queryClient.invalidateQueries({ queryKey: ['project-workspace-tasks-count', recordId] });
  }, [queryClient]);

  const invalidateTaskRelationQueries = React.useCallback((
    taskId: string,
    previous: { type: RelatedObjectType; id: string | null },
    next: { type: RelatedObjectType; id: string | null },
  ) => {
    void queryClient.invalidateQueries({ queryKey: ['tasks', taskId] });
    void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    void queryClient.invalidateQueries({ queryKey: ['task-activities', taskId] });
    void queryClient.invalidateQueries({ queryKey: ['task-time-entries-sum', taskId] });
    void queryClient.invalidateQueries({ queryKey: ['portfolio-projects'] });

    const projectIds = new Set<string>();
    if (previous.type === 'project' && previous.id) projectIds.add(previous.id);
    if (next.type === 'project' && next.id) projectIds.add(next.id);
    // A project page reads its project under its address (`PRJ-7`), which this page does not know
    // for the project the task left: every open project read is refreshed.
    if (projectIds.size > 0) void queryClient.invalidateQueries({ queryKey: ['portfolio-project'] });
    for (const projectId of projectIds) {
      void queryClient.invalidateQueries({ queryKey: ['portfolio-project-task-time', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['portfolio-project-task-time-entries', projectId] });
    }

    for (const related of [previous, next]) refreshRecordTasks(related.type, related.id);
  }, [queryClient, refreshRecordTasks]);

  const buildSidebarPatchRequest = React.useCallback((snapshot: TaskData, patch: Record<string, any>) => {
    const requestPayload = { ...patch };
    delete requestPayload.related_object_name;

    const hasRelatedType = Object.prototype.hasOwnProperty.call(requestPayload, 'related_object_type');
    const hasRelatedId = Object.prototype.hasOwnProperty.call(requestPayload, 'related_object_id');
    if (hasRelatedType !== hasRelatedId) {
      throw new Error(t('portfolio:workspace.task.messages.invalidRelationConfiguration'));
    }

    const nextType = hasRelatedType
      ? (requestPayload.related_object_type ?? null) as RelatedObjectType
      : snapshot.related_object_type;
    const nextId = hasRelatedId
      ? (requestPayload.related_object_id ?? null) as string | null
      : snapshot.related_object_id;

    if (nextType === null && nextId !== null) {
      throw new Error(t('portfolio:workspace.task.messages.invalidStandaloneRelation'));
    }
    const isRelationPatch = hasRelatedType || hasRelatedId;
    // A line the person cannot read comes without its id: the task keeps it while the relation is untouched.
    if (nextType !== null && !nextId && (isRelationPatch || !snapshot.related_object_hidden)) {
      throw new Error(t('portfolio:workspace.task.messages.relatedItemRequired'));
    }

    return {
      endpoint: isRelationPatch
        ? `/tasks/${snapshot.id}/move`
        : nextType === 'project' && nextId
        ? `/portfolio/projects/${nextId}/tasks/${snapshot.id}`
        : `/tasks/${snapshot.id}`,
      payload: requestPayload,
      nextType,
      nextId,
      isRelationPatch,
    };
  }, [t]);

  const enqueueSidebarPatch = React.useCallback((localPatch: Record<string, any>, requestPatch: Record<string, any> = localPatch) => {
    applyFormPatch(localPatch);

    if (isCreate || !task) {
      setDirty(true);
      return;
    }

    const baseSnapshot = currentTaskDraftRef.current ?? liveTask ?? task;
    const snapshot = { ...baseSnapshot, ...localPatch } as TaskData;
    const previousRelatedType = baseSnapshot.related_object_type;
    const previousRelatedId = baseSnapshot.related_object_id;

    setError(null);
    pendingSidebarPatchCountRef.current += 1;
    const save = sidebarSaveQueueRef.current.then(async () => {
      try {
        const { endpoint, payload, nextType, nextId, isRelationPatch } = buildSidebarPatchRequest(snapshot, requestPatch);
        const res = await api.patch(endpoint, payload);
        if ((res?.data as { stillFollowing?: unknown } | undefined)?.stillFollowing === true) setStillFollowing(true);
        pendingSidebarPatchCountRef.current = Math.max(0, pendingSidebarPatchCountRef.current - 1);
        if (isRelationPatch) {
          invalidateTaskRelationQueries(
            snapshot.id,
            { type: previousRelatedType, id: previousRelatedId },
            { type: nextType, id: nextId },
          );
        } else if (pendingSidebarPatchCountRef.current === 0) {
          void queryClient.invalidateQueries({ queryKey: ['tasks', snapshot.id] });
          void queryClient.invalidateQueries({ queryKey: ['tasks'] });
          void queryClient.invalidateQueries({ queryKey: ['task-activities', snapshot.id] });
          if (previousRelatedType === 'project' || nextType === 'project') {
            void queryClient.invalidateQueries({ queryKey: ['portfolio-project'] });
            void queryClient.invalidateQueries({ queryKey: ['portfolio-projects'] });
          }
          refreshRecordTasks(nextType, nextId);
        }
      } catch (saveError) {
        pendingSidebarPatchCountRef.current = Math.max(0, pendingSidebarPatchCountRef.current - 1);
        setError(getApiErrorMessage(saveError, t, t('portfolio:workspace.task.messages.saveFailed')));
        const stored = (await refetch())?.data as TaskData | undefined;
        // The same answer as before renders nothing again: the refused value leaves the panel here.
        if (stored && stored.id === snapshot.id && pendingSidebarPatchCountRef.current === 0) setForm(buildTaskFormFromTask(stored));
        return false;
      }
      return true;
    });
    sidebarSaveQueueRef.current = track(save).then(() => undefined);
  }, [applyFormPatch, buildSidebarPatchRequest, buildTaskFormFromTask, invalidateTaskRelationQueries, isCreate, liveTask, queryClient, refetch, t, task, track]);

  const handleEditSidebarPatch = React.useCallback((patch: Record<string, any>) => {
    if (!canManageCurrentTask) return;
    const targetTask = currentTaskDraftRef.current ?? liveTask ?? task;
    const isProject = targetTask?.related_object_type === 'project';
    void doneGuard.runWithGuard({
      taskId: targetTask?.id ?? '',
      projectId: isProject ? targetTask?.related_object_id ?? undefined : undefined,
      isProjectTask: isProject,
      nextStatus: patch.status,
      apply: () => enqueueSidebarPatch(patch),
    });
  }, [canManageCurrentTask, enqueueSidebarPatch, doneGuard.runWithGuard, liveTask, task]);

  const handleEditRelationChange = React.useCallback((params: { type: RelatedObjectType; id: string | null; name: string | null }) => {
    if (!canManageCurrentTask) return;
    const snapshot = currentTaskDraftRef.current ?? liveTask ?? task;
    const relationChanged = snapshot
      ? snapshot.related_object_type !== params.type || snapshot.related_object_id !== params.id
      : true;
    if (!relationChanged) {
      if (params.name && params.name !== snapshot?.related_object_name) {
        applyFormPatch({ related_object_name: params.name });
      }
      return;
    }
    const localPatch: Record<string, any> = {
      related_object_type: params.type,
      related_object_id: params.id,
      related_object_name: params.name,
      // The relation changed (early return above otherwise): the phase belongs to the old project.
      phase_id: null,
    };

    if (params.type !== null && !params.id) {
      applyFormPatch(localPatch);
      return;
    }

    const requestPatch: Record<string, any> = {
      related_object_type: params.type,
      related_object_id: params.id,
    };
    if (Object.prototype.hasOwnProperty.call(localPatch, 'phase_id')) {
      requestPatch.phase_id = localPatch.phase_id;
    }
    enqueueSidebarPatch(localPatch, requestPatch);
  }, [applyFormPatch, canManageCurrentTask, enqueueSidebarPatch, liveTask, task]);

  // Title blur-to-save: patches only the title field immediately on blur
  const handleTitleSave = React.useCallback(async (newTitle: string) => {
    if (!task || saving || !canManageCurrentTask) return;
    const trimmed = newTitle.trim();
    if (!trimmed || trimmed === task.title) return;
    setTitle(trimmed);
    setError(null);
    try {
      await waitForSidebarSaves();
      const isProject = task.related_object_type === 'project';
      const endpoint = isProject && task.related_object_id
        ? `/portfolio/projects/${task.related_object_id}/tasks/${task.id}`
        : `/tasks/${task.id}`;
      await track(api.patch(endpoint, { title: trimmed }));
      savedTitleRef.current = trimmed;
      titleRef.current = trimmed;
      if (!settleDirty()) typedRef.current = false;
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      refreshRecordTasks(task.related_object_type, task.related_object_id);
      queryClient.invalidateQueries({ queryKey: ['task-activities', task.id] });
    } catch (err) {
      setError(getApiErrorMessage(err, t, t('portfolio:workspace.task.messages.saveFailed')));
    }
  }, [task, saving, canManageCurrentTask, waitForSidebarSaves, queryClient, refreshRecordTasks, settleDirty, t, track]);

  // Description autosave: patches only the description field
  const handleDescriptionAutosave = React.useCallback(async (descToSave: string) => {
    if (!task || isCreate || !canManageCurrentTask || descSavingRef.current) return;
    const trimmed = descToSave.trim() || null;
    const savedTrimmed = savedDescriptionRef.current.trim() || null;
    if (trimmed === savedTrimmed) return;

    descSavingRef.current = true;
    setDescSaveStatus('saving');
    try {
      const isProject = task.related_object_type === 'project';
      const endpoint = isProject && task.related_object_id
        ? `/portfolio/projects/${task.related_object_id}/tasks/${task.id}`
        : `/tasks/${task.id}`;
      const save = api.patch(endpoint, { description: trimmed });
      descSaveRef.current = save.then(() => undefined, () => undefined);
      await save;
      savedDescriptionRef.current = descToSave;
      settleDirty();
      setDescSaveStatus('saved');
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task-activities', task.id] });
      setTimeout(() => setDescSaveStatus((s) => s === 'saved' ? 'idle' : s), 1500);
    } catch (err) {
      setDescSaveStatus('idle');
      setError(getApiErrorMessage(err, t, t('portfolio:workspace.task.messages.saveFailed')));
    } finally {
      descSavingRef.current = false;
    }
  }, [task, isCreate, canManageCurrentTask, queryClient, settleDirty, t]);

  // Debounced description autosave: fires 2s after last change
  React.useEffect(() => {
    if (isCreate || !initialized || !task || !canManageCurrentTask) return;
    const trimmed = description.trim() || null;
    const savedTrimmed = savedDescriptionRef.current.trim() || null;
    if (trimmed === savedTrimmed) return;

    const timer = setTimeout(() => {
      void handleDescriptionAutosave(description);
    }, 2000);
    descAutosaveTimerRef.current = timer;

    return () => clearTimeout(timer);
  }, [description, descriptionAutosaveNonce, isCreate, initialized, task, canManageCurrentTask, handleDescriptionAutosave]);

  const handleSave = async () => {
    if (!task || saving || !canManageCurrentTask) return;
    setSaving(true);
    setError(null);

    try {
      await waitForSidebarSaves();
      const currentType = task.related_object_type;
      const currentId = task.related_object_id;
      const nextType = (form.related_object_type !== undefined ? form.related_object_type : currentType) as RelatedObjectType;
      const nextId = (form.related_object_id !== undefined ? form.related_object_id : currentId) as string | null;
      const relationChanged = nextType !== currentType || nextId !== currentId;

      if (nextType === null && nextId !== null) {
        throw new Error(t('portfolio:workspace.task.messages.invalidStandaloneRelation'));
      }
      // A line the person cannot read comes without its id: the task keeps it while the relation is untouched.
      if (nextType !== null && !nextId && (relationChanged || !task.related_object_hidden)) {
        throw new Error(t('portfolio:workspace.task.messages.relatedItemRequired'));
      }

      const endpoint = nextType === 'project' && nextId
        ? `/portfolio/projects/${nextId}/tasks/${task.id}`
        : `/tasks/${task.id}`;

      // Only what this page changed: a page open since long never writes its older values back.
      const payload: Record<string, any> = title.trim() !== savedTitleRef.current.trim() ? { title: title.trim() } : {};
      if ((description.trim() || null) !== (savedDescriptionRef.current.trim() || null)) payload.description = description.trim() || null;
      const changed = (field: string) => (form as any)[field] !== undefined
        && JSON.stringify((form as any)[field]) !== JSON.stringify((task as any)[field]);

      const editableFields = [
        'status',
        'task_type_id',
        'priority_level',
        'start_date',
        'due_date',
        'assignee_user_id',
        'creator_id',
        'phase_id',
        'labels',
        'viewer_ids',
      ] as const;
      for (const field of editableFields) {
        if (changed(field)) payload[field] = (form as any)[field];
      }

      const canEditClassification = nextType === null || nextType === 'project';
      if (canEditClassification) {
        const classificationFields = ['source_id', 'category_id', 'stream_id', 'company_id'] as const;
        for (const field of classificationFields) {
          if (!changed(field)) continue;
          if (relationChanged && nextType === 'project' && !classificationTouchedRef.current[field]) continue;
          payload[field] = (form as any)[field];
        }
      }

      if (relationChanged) {
        await api.patch(`/tasks/${task.id}/move`, {
          related_object_type: nextType,
          related_object_id: nextId,
        });
      }

      if (Object.keys(payload).length > 0) await api.patch(endpoint, payload);
      savedDescriptionRef.current = description;
      savedTitleRef.current = title.trim();
      typedRef.current = false;
      setDirty(false);
      resetClassificationTouched();
      await refetch();
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['task-activities', task.id] });
      if (relationChanged) {
        invalidateTaskRelationQueries(
          task.id,
          { type: currentType, id: currentId },
          { type: nextType, id: nextId },
        );
      } else {
        refreshRecordTasks(nextType, nextId);
      }
    } catch (error) {
      setError(getApiErrorMessage(error, t, t('portfolio:workspace.task.messages.saveFailed')));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!task || !(await dialogs.confirm({
      message: t('portfolio:workspace.task.confirmations.deleteTask'),
      confirmLabel: t('common:buttons.delete'),
      intent: 'danger',
    }))) return;
    try {
      await waitForSidebarSaves();
      await api.delete('/tasks/bulk', { data: { ids: [task.id] } });
      // The page leaves first. This task's query (keyed by T-n or by its id) is dropped
      // so it is not read again, then the lists read again.
      setDeletedId(id);
      navigate(originPath);
      queryClient.removeQueries({ queryKey: ['tasks', id], exact: true });
      if (task.id !== id) queryClient.removeQueries({ queryKey: ['tasks', task.id], exact: true });
      void queryClient.invalidateQueries({
        queryKey: ['tasks'],
        predicate: (q) => q.queryKey[1] !== id && q.queryKey[1] !== task.id,
      });
      refreshRecordTasks(task.related_object_type, task.related_object_id);
    } catch (error) {
      setError(getApiErrorMessage(error, t, t('portfolio:workspace.task.messages.deleteFailed')));
    }
  };

  // Close, back, the parent breadcrumb, the project link and a menu link share one question.
  // A saved task: Stay, Save and leave, Leave without saving. A new task with typed content:
  // Stay, Leave without saving. The link guard and the clicked control can both ask, so one
  // click keeps a single answer. Clearing the description debounce does not re-run the effect
  // that owns it, so Stay starts it again.
  const leaveInFlightRef = React.useRef<Promise<boolean> | null>(null);
  const confirmUnsavedLeave = async (): Promise<boolean> => {
    if (leaveInFlightRef.current) return leaveInFlightRef.current;
    const run = (async (): Promise<boolean> => {
      if (isCreate) {
        if (!dirtyRef.current) return true;
        const leave = await dialogs.confirm(unsavedConfirm(t, 'leaveWithoutSaving'));
        if (!leave) return false;
        dirtyRef.current = false;
        setDirty(false);
        return true;
      }

      const resumeDescriptionAutosave = descAutosaveTimerRef.current != null;
      if (descAutosaveTimerRef.current) {
        clearTimeout(descAutosaveTimerRef.current);
        descAutosaveTimerRef.current = null;
      }
      await waitForSidebarSaves();
      // A description on its way to the server is not unsaved: its answer says so.
      await descSaveRef.current;
      if (!dirtyRef.current) return true;
      const outcome = await dialogs.confirmOutcome({
        ...unsavedConfirm(t, 'saveAndLeave'),
        stayLabel: t('common:unsaved.leaveWithoutSaving.cancel'),
      });
      if (outcome === 'stay') {
        if (resumeDescriptionAutosave) setDescriptionAutosaveNonce((n) => n + 1);
        return false;
      }
      if (outcome === 'confirm') {
        setSaving(true);
        try { await handleSave(); } catch { setSaving(false); return false; }
        setSaving(false);
      } else {
        if (task) {
          setTitle(task.title || '');
          setDescription(task.description || '');
          setForm(buildTaskFormFromTask(task));
        }
        typedRef.current = false;
        resetClassificationTouched();
        setDirty(false);
      }
      // The ref updates in an effect, which is too late for the replayed click of a guarded link.
      dirtyRef.current = false;
      return true;
    })();
    leaveInFlightRef.current = run;
    try {
      return await run;
    } finally {
      if (leaveInFlightRef.current === run) leaveInFlightRef.current = null;
    }
  };
  const handleBack = async () => {
    // The new task is being written: the page will open it, so the way back waits as Cancel does.
    if (isCreationWriting(workspaceRef.current)) return;
    if (!(await confirmUnsavedLeave())) return;
    navigate(originPath);
  };
  useLeaveGuard(() => dirtyRef.current, confirmUnsavedLeave);
  useUnloadGuard(
    () => !isCreate && (dirtyRef.current || descSavingRef.current),
    () => { void handleDescriptionAutosave(descriptionRef.current); },
  );

  // Navigation for prev/next
  const sort = cleanedSearchParams.get('sort') || 'created_at:DESC';
  const q = cleanedSearchParams.get('q') || '';
  const filters = cleanedSearchParams.get('filters') || '';
  // Read scope params for filtered navigation
  const involvedUserId = cleanedSearchParams.get('involvedUserId') || undefined;
  const teamId = cleanedSearchParams.get('teamId') || undefined;
  const applicationId = cleanedSearchParams.get('applicationId') || undefined;
  const assetId = cleanedSearchParams.get('assetId') || undefined;
  const navExtraParams = React.useMemo(() => {
    const params: Record<string, string | undefined> = {};
    if (involvedUserId) params.involvedUserId = involvedUserId;
    if (teamId) params.teamId = teamId;
    if (applicationId) params.applicationId = applicationId;
    if (assetId) params.assetId = assetId;
    return Object.keys(params).length > 0 ? params : undefined;
  }, [involvedUserId, applicationId, assetId, teamId]);
  const navCurrentId = taskMatchesCurrentRoute ? task?.id || '' : '';
  const entityOrigin = origin.kind === 'tasks' ? null : origin;
  // The origin's tasks, read by its uuid: the same entry as the panel of its page.
  const entityListQuery = useQuery({
    queryKey: entityOrigin && originUuid ? entityTasksQueryKey(entityOrigin.kind, originUuid) : ['entity-tasks', 'idle'],
    queryFn: async () => {
      if (!entityOrigin || !originUuid) return [] as Array<{ id: string; item_number?: number | null; status: string; phase_id?: string | null }>;
      const res = await api.get<Array<{ id: string; item_number?: number | null; status: string; phase_id?: string | null }>>(
        entityTasksEndpoint(entityOrigin.kind, originUuid),
      );
      return res.data || [];
    },
    enabled: Boolean(entityOrigin && originUuid) && !isCreate,
  });
  const entityListFilters = React.useMemo(
    () => parseEntityTaskListFilters(cleanedSearchParams),
    [cleanedSearchParams],
  );
  const entityNav = React.useMemo(() => navFromTaskList(
    navCurrentId,
    filterEntityTasks(entityListQuery.data || [], {
      statuses: entityListFilters.statuses,
      phases: origin.kind === 'project' ? entityListFilters.phases : [],
    }),
    { isLoading: Boolean(entityOrigin) && entityListQuery.isLoading },
  ), [entityListFilters.phases, entityListFilters.statuses, entityListQuery.data, entityListQuery.isLoading, entityOrigin, navCurrentId, origin.kind]);
  const globalNav = useTaskNav({
    id: navCurrentId,
    sort,
    q,
    filters,
    extraParams: navExtraParams,
    enabled: origin.kind === 'tasks' && !isCreate,
  });
  const nav = origin.kind === 'tasks' ? globalNav : entityNav;
  const { total, index, hasPrev, hasNext, prevId, nextId } = isCreate
    ? { total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null as any, nextId: null as any }
    : nav;

  const confirmAndNavigate = React.useCallback(async (targetId: string | null) => {
    if (!targetId) return;
    // Flush pending description autosave (handleSave includes description in payload)
    if (descAutosaveTimerRef.current) {
      clearTimeout(descAutosaveTimerRef.current);
      descAutosaveTimerRef.current = null;
    }
    await waitForSidebarSaves();
    await descSaveRef.current;
    if (dirtyRef.current) {
      const proceed = await dialogs.confirm(unsavedConfirm(t, 'saveAndLeave'));
      if (proceed) {
        setSaving(true);
        try { await handleSave(); } catch { setSaving(false); return; }
        setSaving(false);
      } else {
        // Reset form to task data
        if (task) {
          setTitle(task.title || '');
          setDescription(task.description || '');
          setForm(buildTaskFormFromTask(task));
        }
        typedRef.current = false;
        resetClassificationTouched();
        setDirty(false);
      }
    }
    const qs = cleanedSearchParams.toString();
    navigate(`/portfolio/tasks/${targetId}/${activeTab}${qs ? `?${qs}` : ''}`);
  }, [activeTab, buildTaskFormFromTask, cleanedSearchParams, dialogs, handleSave, navigate, resetClassificationTouched, task, t, waitForSidebarSaves]);

  // A tab change keeps the page: the pending description and side panel saves go first.
  const handleTabChange = React.useCallback(async (nextTab: string) => {
    if (nextTab === activeTab) return;
    if (descAutosaveTimerRef.current) {
      clearTimeout(descAutosaveTimerRef.current);
      descAutosaveTimerRef.current = null;
      await handleDescriptionAutosave(description);
    }
    await waitForSidebarSaves();
    const qs = cleanedSearchParams.toString();
    navigate(`/portfolio/tasks/${id}/${nextTab}${qs ? `?${qs}` : ''}`);
  }, [activeTab, cleanedSearchParams, description, handleDescriptionAutosave, id, navigate, waitForSidebarSaves]);
  const taskTabs = React.useMemo(() => [
    { key: 'overview', label: t('portfolio:workspace.task.tabs.overview') },
    { key: RECORD_HISTORY_TAB_KEY, label: t('portfolio:workspace.task.tabs.history') },
  ], [t]);

  // Creation at the title: the new page creates the task when its title is committed, then the task
  // shows Done and Cancel until the person leaves it.
  const creationReturn = useCreationReturn(originPath);
  const creation = useRecordCreation({
    family: 'tasks',
    apiBase: task?.related_object_type === 'project' && task.related_object_id
      ? `/portfolio/projects/${task.related_object_id}/tasks`
      : '/tasks',
    recordId: !isCreate && taskMatchesCurrentRoute ? task?.id ?? null : null,
    listPath: originPath,
    recordLabel: t('portfolio:workspace.task.creation.record'),
    queryKeyPrefixes: ['tasks', 'project-tasks', 'project-workspace-tasks-count', 'contract-tasks', 'spend_item-tasks', 'incident'],
    onError: setError,
  });

  // The real name when the origin query has it. The type label stands in only when that name
  // cannot be read (the query failed, or it has not answered yet).
  const createRelationPreviewName = createRelation.name
    ?? fetchedOriginName
    ?? (createRelation.type ? t(`portfolio:context.${createRelation.type}`) : null);

  // The task as the new page shows it, dimmed: the defaults it will be created with.
  const createDraft = React.useMemo<TaskData | null>(() => (isCreate ? {
    id: '',
    item_number: null,
    title: '',
    description: '',
    status: (form.status as TaskStatus) || 'open',
    task_type_id: form.task_type_id || defaultTaskTypeId,
    task_type_name: null,
    priority_level: form.priority_level || 'normal',
    priority_score: null as unknown as number,
    start_date: null,
    due_date: null,
    assignee_user_id: form.assignee_user_id ?? null,
    assignee_name: null,
    creator_id: form.creator_id ?? null,
    creator_name: null,
    owner_ids: [],
    viewer_ids: [],
    labels: [],
    application_ids: canReadApplications ? [] : null,
    asset_ids: canReadAssets ? [] : null,
    applications: canReadApplications ? [] : null,
    assets: canReadAssets ? [] : null,
    related_object_type: createRelation.type as TaskData['related_object_type'],
    related_object_id: createTargetId,
    related_object_name: createRelationPreviewName,
    phase_id: form.phase_id ?? null,
    phase_name: null,
    source_id: createClassification.source_id ?? null,
    source_name: null,
    category_id: createClassification.category_id ?? null,
    category_name: null,
    stream_id: createClassification.stream_id ?? null,
    stream_name: null,
    company_id: createClassification.company_id ?? null,
    company_name: null,
    created_at: '',
    updated_at: '',
  } : null), [canReadApplications, canReadAssets, createClassification, createRelation, createRelationPreviewName, createTargetId, defaultTaskTypeId, form, isCreate]);

  // The title creates the task through the route of its relation, with the defaults the creation
  // form sent with only a title; the page moves to it, every tab open, with Done and Cancel. A title
  // committed before the defaults are read waits for them.
  const titleCreation = useTitleCreation<TaskData>({
    isCreate,
    requiredMessage: t('common:creation.titleRequired'),
    ready: createDefaultsReady,
    post: async (value) => {
      const relation = createRelation;
      const withClassification = !relation.type || relation.type === 'project';
      const payload: Record<string, unknown> = {
        title: value,
        description: null,
        status: form.status || 'open',
        priority_level: form.priority_level || 'normal',
        start_date: null,
        due_date: null,
        assignee_user_id: form.assignee_user_id || null,
        creator_id: form.creator_id || null,
        phase_id: form.phase_id || null,
        viewer_ids: [],
        labels: [],
        task_type_id: form.task_type_id || defaultTaskTypeId || null,
        application_ids: [],
        asset_ids: [],
        ...(withClassification ? createClassification : {}),
      };
      let endpoint = '/tasks/standalone';
      if (relation.type && createTargetId) {
        endpoint = entityTasksEndpoint(relation.type, createTargetId);
      }
      return (await api.post<TaskData & { creation_token: string }>(endpoint, payload)).data;
    },
    onCreated: async (created, token, stillHere) => {
      const relation = createRelation;
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      refreshRecordTasks(relation.type, createTargetId);
      const reference = created.item_number ? formatItemRef('task', created.item_number) : created.id;
      // The create answers with the row alone (no names of its linked records): the page opens on
      // the task as read, or on that row with what the new page knew if the read fails.
      const full = await api.get<TaskData>(`/tasks/${created.id}`).then((r) => r.data).catch(() => null);
      // The person left meanwhile: the task is kept, nobody is brought back to it.
      if (!stillHere()) return;
      creation.startCreation({ recordId: created.id, token, returnTo: creationReturn });
      queryClient.setQueryData(['tasks', reference], full || {
        ...created,
        application_ids: null,
        asset_ids: null,
        applications: null,
        assets: null,
        related_object_name: createRelationPreviewName,
      });
      const qs = cleanedSearchParams.toString();
      navigate(`/portfolio/tasks/${reference}/overview${qs ? `?${qs}` : ''}`, { replace: true });
    },
    errorMessage: (err) => getApiErrorMessage(err, t, t('portfolio:workspace.task.messages.createFailed')),
    onStart: () => setError(null),
  });

  // What is still being typed or queued on the task being created: saved before Done and Cancel.
  const flushCreatedTask = React.useCallback(async () => {
    if (descAutosaveTimerRef.current) {
      clearTimeout(descAutosaveTimerRef.current);
      descAutosaveTimerRef.current = null;
    }
    await descSaveRef.current;
    if ((description.trim() || null) !== (savedDescriptionRef.current.trim() || null)) {
      await handleDescriptionAutosave(description);
    }
    await waitForSidebarSaves();
  }, [description, handleDescriptionAutosave, waitForSidebarSaves]);

  // Create on the new page, where the title is the only field; Done on the task being created: what
  // is still being typed is saved, then the task is kept and closed.
  const createAction = React.useCallback(async () => {
    if (isCreate) {
      titleCreation.create();
      return;
    }
    await flushCreatedTask();
    dirtyRef.current = false;
    setDirty(false);
    creation.finishCreation();
  }, [creation, flushCreatedTask, isCreate, titleCreation]);

  // Cancel: the new page is left; the task being created is deleted, after a confirmation when more
  // than its title was given (counted once what is still typed is saved).
  const cancelAction = React.useCallback(async () => {
    if (isCreate) {
      navigate(creationReturn);
      return;
    }
    await flushCreatedTask();
    if (await creation.cancelCreation()) {
      dirtyRef.current = false;
      setDirty(false);
    }
  }, [creation, creationReturn, flushCreatedTask, isCreate, navigate]);

  // The properties panel is open on the new page and on the task being created, whatever its
  // stored state; its toggle works on the created task; afterwards it follows its stored state.
  const creating = isCreate || creation.beingCreated;
  const [creationDrawerOpen, setCreationDrawerOpen] = React.useState(true);
  React.useEffect(() => {
    setCreationDrawerOpen(true);
  }, [task?.id]);
  const shownDrawerOpen = creating ? creationDrawerOpen : drawerOpen;
  const toggleDrawer = React.useCallback(() => {
    if (creating) setCreationDrawerOpen((o) => !o);
    else setDrawerOpen((o: boolean) => !o);
  }, [creating]);

  const contentSpacing = {
    section: 3,
    sectionLarge: 4,
  } as const;
  const handleMainContentScroll = React.useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const nextScrolled = event.currentTarget.scrollTop > 4;
    setIsContentScrolled((prev) => (prev === nextScrolled ? prev : nextScrolled));
  }, []);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      // A task being created takes it as Create (`CreationActions`).
      if (!canManageCurrentTask) return;

      // Cancel pending description debounce — handleSave includes description
      if (descAutosaveTimerRef.current) {
        clearTimeout(descAutosaveTimerRef.current);
        descAutosaveTimerRef.current = null;
      }

      if (!dirty || saving) return;
      void handleSave();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canManageCurrentTask, dirty, saving, handleSave]);

  // Keyboard shortcuts: J/K/←/→ for navigation, Escape to close
  React.useEffect(() => {
    if (isCreate) return;
    const handler = (e: KeyboardEvent) => {
      // Ignore when typing in an input/textarea/contenteditable
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable) return;
      // Skip if modifier keys are held
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      switch (e.key) {
        case 'j':
        case 'ArrowLeft':
          // While the task is being created, previous and next wait until the person leaves it.
          if (hasPrev && !creation.beingCreated) { e.preventDefault(); void confirmAndNavigate(prevId); }
          break;
        case 'k':
        case 'ArrowRight':
          if (hasNext && !creation.beingCreated) { e.preventDefault(); void confirmAndNavigate(nextId); }
          break;
        case 'Escape':
          e.preventDefault();
          void handleBack();
          break;
        case 'p':
          e.preventDefault();
          toggleDrawer();
          break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isCreate, hasPrev, hasNext, prevId, nextId, confirmAndNavigate, handleBack, creation.beingCreated, toggleDrawer]);

  const workspaceRef = React.useRef<HTMLDivElement>(null);
  useCreationFieldFocus(workspaceRef, `${isCreate ? 'new' : 'record'}:${activeTab}`);

  // A task is added to a project only by a person who contributes to it: otherwise the address of
  // a new project task leads to the access denied page, as the creation would be refused.
  const createProjectRefusal = (createProjectError as { response?: { status?: number } } | null)?.response?.status;
  if (isCreate && originProjectId && (createProject?.can_contribute === false || createProjectRefusal === 403 || createProjectRefusal === 404)) {
    return <Navigate to="/403" replace state={{ from: location.pathname } satisfies ForbiddenState} />;
  }

  // Nothing of the new task shows before the project read says whether the person contributes.
  if ((isCreate && originProjectId && createProjectStatus === 'pending') || (!isCreate && isLoading && !task)) {
    return (
      <Box sx={{ p: 3 }}>
        <Typography color="text.secondary">{t('portfolio:workspace.task.messages.loading')}</Typography>
      </Box>
    );
  }

  if (!isCreate && !task) {
    return (
      <RecordNotFound message={t('portfolio:workspace.task.messages.notFound')} listPath={originPath} />
    );
  }

  // The new page shows the draft; a task page, the task.
  const effectiveTask = (isCreate ? createDraft : displayedTask || task) as TaskData;
  const isProjectTask = effectiveTask.related_object_type === 'project';
  const hasConvertedRequest = Boolean(task?.converted_request_id || task?.converted_request_hidden);
  // The conversion creates a request and leaves the project alone: it asks for the tasks right.
  const canConvertToRequest = canManage && !isShowingPreviousTask && canCreateRequest;
  const headerRelatedType = effectiveTask.related_object_type;
  const headerRelatedId = effectiveTask.related_object_id;
  const headerProjectAddress = headerRelatedType === 'project' && headerRelatedId ? relatedAddressOf('project', headerRelatedId) : null;
  const sidebarProjectWorkspaceLink = (
    headerProjectAddress
      ? buildProjectWorkspacePath(headerProjectAddress)
      : null
  );

  // The overview of a task; the new page's, from the draft, with nothing that needs a task id.
  const overview = (
    <>
      {/* Description */}
      <Box sx={{ mb: contentSpacing.sectionLarge }} data-creation-description={isCreate || canManageCurrentTask ? '' : undefined}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
          <Typography variant="subtitle2" fontWeight={500}>
            {t('portfolio:labels.description')}
          </Typography>
          {descSaveStatus === 'saved' && (
            <Typography
              sx={{
                fontSize: 12,
                color: 'kanap.text.secondary',
                fontWeight: 400,
              }}
            >
              {'✓ '}{t('common:status.saved')}
            </Typography>
          )}
        </Stack>
        {initialized ? (
          <React.Suspense fallback={<Box sx={{ minHeight: 10 * 24, border: 1, borderColor: 'divider', borderRadius: 1 }} />}>
            <MarkdownEditor
              key={`task-description:${editorKey || 'create'}:${descriptionResetNonce}`}
              value={description}
              onChange={(val) => { descriptionRef.current = val; setDescription(val); typedRef.current = true; if (isCreate) setDirty(true); else settleDirty(); }}
              placeholder={t('portfolio:workspace.task.description.placeholder')}
              minRows={10}
              maxRows={26}
              collapsedRows={16}
              disabled={!isCreate && !canManageCurrentTask}
              onImageUpload={handleUploadImage}
              onImageUrlImport={handleImportImageUrl}
              focusNonce={descriptionFocusNonce}
              refreshNonce={descriptionResetNonce}
              hideToolbarUntilFocus
              surface
              delegateWheelUntilFocus
            />
          </React.Suspense>
        ) : (
          <Box sx={{ minHeight: 10 * 24, border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
            <Typography color="text.secondary">{t('common:status.loading')}</Typography>
          </Box>
        )}
      </Box>

      {/* Attachments */}
      {(isCreate || canManageCurrentTask || attachments.length > 0) && (
        <Box sx={{ mb: contentSpacing.section }}>
          <TaskAttachments
            taskId={effectiveTask.id}
            attachments={isCreate ? [] : attachments}
            onUpload={handleUploadAttachment}
            onDelete={handleDeleteAttachment}
            canManage={isCreate || canManageCurrentTask}
          />
        </Box>
      )}

      <Divider sx={{ my: contentSpacing.section }} />

      {/* Activity Section */}
      <TaskActivity
        taskId={effectiveTask.id}
        projectId={isProjectTask && effectiveTask.related_object_id ? effectiveTask.related_object_id : undefined}
        readOnly={!isCreate && !canManageCurrentTask}
        relatedObjectType={effectiveTask.related_object_type ?? undefined}
        currentStatus={effectiveTask.status}
        totalTimeHours={totalTimeHours}
        initialStatus={initialStatus}
        commentFocusNonce={commentFocusNonce}
      />
    </>
  );

  const propertiesDrawer = shownDrawerOpen ? (
    <TaskPropertiesDrawer
      task={effectiveTask}
      open
      onToggle={toggleDrawer}
      onPatch={handleEditSidebarPatch}
      readOnly={!isCreate && !canManageCurrentTask}
      totalTimeHours={totalTimeHours}
      isCreate={isCreate}
      onRelationChange={handleEditRelationChange}
      projectWorkspaceLink={sidebarProjectWorkspaceLink}
    />
  ) : null;
  // The new page's panel is the draft's, out of reach. On a wide screen its left edge widens it,
  // the new page's too.
  const previewedDrawer = isCreate && propertiesDrawer
    ? <CreationPreview sx={{ display: 'flex', flexShrink: 0 }}>{propertiesDrawer}</CreationPreview>
    : propertiesDrawer;
  const drawerArea = !previewedDrawer || isMobile ? previewedDrawer : (
    <ResizablePropertiesPanel
      ariaLabel={t('portfolio:workspace.resizeProperties')}
      storageKey="kanap.taskDetail.drawerWidth"
      lift={Math.abs(taskDetailTokens.drawer.panelTop)}
    >
      {previewedDrawer}
    </ResizablePropertiesPanel>
  );

  return (
    <Box ref={workspaceRef} data-workspace-shell="" onKeyDownCapture={followCreationFields} sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <TaskDetailHeader
        saveStatus={isCreate ? undefined : saveStatus}
        taskId={task?.id ?? ''}
        itemNumber={task?.item_number ?? null}
        title={title}
        status={effectiveTask.status}
        priorityLevel={effectiveTask.priority_level as PriorityLevel}
        priorityScore={task?.priority_score ?? null}
        assigneeUserId={effectiveTask.assignee_user_id}
        assigneeName={effectiveTask.assignee_name}
        dueDate={effectiveTask.due_date}
        isProjectTask={isProjectTask && !!effectiveTask.related_object_id}
        hasConvertedRequest={hasConvertedRequest}
        projectId={isProjectTask ? headerProjectAddress : null}
        projectName={isProjectTask ? (effectiveTask.related_object_name ?? null) : null}
        onNavigateToProject={(pid) => {
          void confirmUnsavedLeave().then((ok) => {
            if (ok) navigate(buildProjectWorkspacePath(pid));
          });
        }}
        currentIndex={index}
        totalCount={total}
        hasPrev={hasPrev}
        hasNext={hasNext}
        onPrev={() => confirmAndNavigate(prevId)}
        onNext={() => confirmAndNavigate(nextId)}
        onClose={handleBack}
        onConvertToRequest={() => setConvertToRequestOpen(true)}
        onDelete={handleDelete}
        onTitleChange={(v) => { titleRef.current = v; setTitle(v); typedRef.current = true; if (isCreate) setDirty(true); else settleDirty(); }}
        onTitleSave={(value) => {
          if (isCreate) {
            titleCreation.commit(value);
            return;
          }
          void handleTitleSave(value);
        }}
        onMetadataPatch={handleEditSidebarPatch}
        canManage={isCreate ? canManage : canManageCurrentTask}
        canDelete={canDeleteCurrentTask}
        canConvertToRequest={canConvertToRequest}
        convertDisabledTitle={
          hasConvertedRequest
            ? (task?.converted_request_item_number
              ? t('portfolio:workspace.task.actions.alreadyConvertedWithReference', { reference: `REQ-${task.converted_request_item_number}` })
              : t('portfolio:workspace.task.actions.alreadyConverted'))
            : (!canCreateRequest ? t('portfolio:workspace.task.actions.convertRequiresPermission') : undefined)
        }
        crumbs={taskCrumbs}
        onOriginClick={handleBack}
        onParentClick={(href) => {
          void confirmUnsavedLeave().then((ok) => {
            if (ok) navigate(href);
          });
        }}
        tabs={isCreate ? taskTabs.map((tab) => ({ ...tab, disabled: true })) : taskTabs}
        activeTab={activeTab}
        onTabChange={(next) => { void handleTabChange(next); }}
        onTabClick={rememberTab}
        creationActions={creating ? (
          <CreationActions
            done={!isCreate}
            busy={creation.cancelling}
            writing={titleCreation.writing}
            onCreate={() => { void createAction(); }}
            onCancel={() => { void cancelAction(); }}
          />
        ) : undefined}
        titleToGive={isCreate}
        titleError={isCreate ? titleCreation.titleError : undefined}
        titleFocusRequest={titleCreation.focusRequest}
        titleRequiredMessage={creating ? t('common:creation.titleRequired') : undefined}
        onTitleDraftChange={isCreate ? titleCreation.onTitleDraftChange : undefined}
        onTitleCancel={isCreate ? () => { void cancelAction(); } : undefined}
      />

      {error && (
        <Alert severity="error" onClose={() => setError(null)} sx={{ mx: 2, mt: 1 }}>
          {error}
        </Alert>
      )}
      {stillFollowing && (
        <Alert severity="info" onClose={() => setStillFollowing(false)} sx={{ mx: 2, mt: 1 }} data-testid="task-still-following">
          {t('portfolio:workspace.task.messages.stillFollowing')}
        </Alert>
      )}

      {/* Work Area: Content + Tab-anchor + Drawer. Below md the drawer stacks under the content:
          natural height, the app scroller scrolls the page (as PortfolioDetailWorkspaceShell). */}
      <Box
        sx={{
          flex: isMobile ? '1 0 auto' : 1,
          display: 'flex',
          flexDirection: isMobile ? 'column' : 'row',
          overflow: 'visible',
          position: 'relative',
          minHeight: 380,
        }}
      >
        {/* Content column — 26px right gutter for the tab to sit in */}
        <Box
          data-creation-panel="main"
          data-primary-scroll={isMobile ? undefined : ''}
          tabIndex={isMobile ? undefined : -1}
          sx={{ flex: isMobile ? 'none' : 1, minWidth: 0, overflow: isMobile ? 'visible' : 'auto', outline: 'none', pt: '8px', pl: isCompact ? 2 : 3, pr: isCompact ? 2 : isMobile ? 3 : '29px', pb: 3 }}
          onScroll={handleMainContentScroll}
        >
          {isCreate ? <CreationPreview>{overview}</CreationPreview> : activeTab === 'overview' && overview}
          {!isCreate && task && activeTab === RECORD_HISTORY_TAB_KEY && (
            <WorkspaceTabBoundary resetKey={activeTab} onRetry={historyTab.retry}>
              <React.Suspense fallback={null}>
                <HistoryTab key={task.id} table="tasks" recordId={task.id} />
              </React.Suspense>
            </WorkspaceTabBoundary>
          )}
        </Box>

        {/* Tab-anchor: zero-width column with absolutely-positioned classeur tab */}
        {!isMobile && (
          <Box sx={{ width: 0, position: 'relative', alignSelf: 'stretch' }}>
            <Box
              component="button"
              onClick={toggleDrawer}
              disabled={isCreate}
              aria-label={shownDrawerOpen ? t('portfolio:workspace.closeProperties') : t('portfolio:workspace.openProperties')}
              aria-expanded={shownDrawerOpen}
              sx={(theme) => ({
                position: 'absolute',
                top: taskDetailTokens.drawer.tabTop,
                right: 0,
                width: 26,
                height: 120,
                bgcolor: shownDrawerOpen ? theme.palette.kanap.tab.bgActive : theme.palette.kanap.tab.bg,
                border: `1px solid ${shownDrawerOpen ? theme.palette.kanap.tab.borderActive : theme.palette.kanap.tab.border}`,
                borderRight: 'none',
                borderRadius: '8px 0 0 8px',
                cursor: isCreate ? 'default' : 'pointer',
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                p: 0,
                transition: 'background-color 0.15s, border-color 0.15s',
                '&:hover': {
                  bgcolor: shownDrawerOpen ? theme.palette.kanap.tab.bgActive : theme.palette.kanap.tab.bgHover,
                },
              })}
            >
              <Box
                component="span"
                sx={(theme) => ({
                  writingMode: 'vertical-rl',
                  transform: 'rotate(180deg)',
                  fontSize: '11px',
                  fontWeight: 500,
                  letterSpacing: '0.03em',
                  color: shownDrawerOpen ? theme.palette.kanap.tab.fgActive : theme.palette.kanap.tab.fg,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  pointerEvents: 'none',
                })}
              >
                <Box component="span" sx={{ fontSize: '14px', lineHeight: 1 }}>
                  {shownDrawerOpen ? '›' : '‹'}
                </Box>
                <span>{t('workspace.sidebarTitle')}</span>
              </Box>
            </Box>
          </Box>
        )}

        {/* Properties drawer, on the right */}
        {drawerArea}
      </Box>

      {task && (
        <ConvertToRequestDialog
          open={convertToRequestOpen}
          onClose={() => setConvertToRequestOpen(false)}
          task={{
            id: task.id,
            item_number: task.item_number,
            title: task.title,
            description: task.description,
          }}
          onSuccess={(requestAddress) => {
            setConvertToRequestOpen(false);
            queryClient.invalidateQueries({ queryKey: ['tasks', task.id] });
            queryClient.invalidateQueries({ queryKey: ['tasks'] });
            if (requestAddress) {
              navigate(`${buildItemPath('request', requestAddress)}/summary`);
              return;
            }
            void refetch();
          }}
        />
      )}
      {doneGuard.dialog}
    </Box>
  );
}
