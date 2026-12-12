import React from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, IconButton, LinearProgress, Stack, Typography, useTheme,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import api from '../../api';
import { formatShortDate } from '../../lib/dateFormat';
import { useProjectNav } from '../../hooks/useProjectNav';
import { useClassificationDefaults } from '../../hooks/useClassificationDefaults';
import { useAuth } from '../../auth/AuthContext';
import DependencySelector from './components/DependencySelector';
import RelationsSectionTitle from './components/RelationsSectionTitle';
import StatusChangeDialog from './components/StatusChangeDialog';
import { type ScoringEditorHandle } from './editors/ScoringEditor';
import { type EffortAllocationData } from './components/EffortAllocationTable';
import { useRecentlyViewed } from '../workspace/hooks/useRecentlyViewed';
import { buildInlineImageUrl, resolveInlineImageTenantSlug } from '../../utils/inlineImageUrls';
import { buildItemPath, formatItemRef, itemAddress } from '../../utils/item-ref';
import useRecordEditorKey from '../../components/workspace/useRecordEditorKey';
import { getDotColor, PROJECT_STATUS_COLORS } from '../../utils/statusColors';
import { type IntegratedDocumentEditorHandle } from '../../components/IntegratedDocumentEditor';
import MetadataUserPicker, { formatMetadataUserName } from '../../components/workspace/MetadataUserPicker';
import SendLinkButton from '../../components/workspace/SendLinkButton';
import RoadmapLinkButton, { ROADMAP_STATUSES } from './components/roadmap-board/RoadmapLinkButton';
import PortfolioDetailWorkspaceShell from './workspace/PortfolioDetailWorkspaceShell';
import {
  PortfolioMetadataItem,
  PortfolioProgressMetadata,
  PortfolioScoreMetadata,
  PortfolioStatusMetadata,
} from './workspace/PortfolioMetadataBar';
import ProjectPropertyPanel from './workspace/project/ProjectPropertyPanel';
import ProjectSummaryTab from './workspace/project/ProjectSummaryTab';
import WorkspaceTabLoadingFallback from './workspace/WorkspaceTabLoadingFallback';
import { getProjectWorkspaceInclude } from './workspace/workspace-detail-includes';
import { useTranslation } from 'react-i18next';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import {
  getProjectStatusLabel,
  getProjectStatusOptions,
} from '../../utils/portfolioI18n';
import { useTenant } from '../../tenant/TenantContext';
import { useRecordTitle } from '../../tenant/workspaceTitle';
import { useLocale } from '../../i18n/useLocale';
import { getScoreColor } from '../tasks/theme/taskDetailTokens';
import { fetchProjectTasksCount } from '../../utils/workspaceTabCounts';
import { portfolioLinksKey, usePortfolioRelationsBadge } from './workspace/portfolioRelations';
import { unsavedConfirm, useKanapDialogs } from '../../components/design';
import { carryListFilters } from '../../lib/listContext';
import { WorkspaceTabBoundary, retryableLazy } from '../../components/workspace/WorkspaceTabBoundary';
import { CreationActions, CreationPreview, useCreationReturn, useRecordCreation, useTitleCreation } from '../../components/workspace/creation';
import { RECORD_HISTORY_TAB_KEY, recordHistoryQueryKey } from '../../components/history/recordHistoryTabKey';

type TabKey = 'summary' | 'tasks' | 'timeline' | 'effort' | 'costs' | 'scoring' | 'relations' | 'knowledge' | typeof RECORD_HISTORY_TAB_KEY;
type LegacyPanelRoute = 'overview' | 'activity' | 'team';
type RouteTabKey = TabKey | LegacyPanelRoute;
type DependencyTarget = { type: 'request' | 'project'; id: string; name: string };

const PROJECT_TAB_KEYS: TabKey[] = ['summary', 'tasks', 'timeline', 'effort', 'costs', 'scoring', 'relations', 'knowledge', RECORD_HISTORY_TAB_KEY];

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  waiting_list: ['planned', 'on_hold', 'cancelled'],
  planned: ['in_progress', 'on_hold', 'cancelled'],
  in_progress: ['in_testing', 'done', 'on_hold', 'cancelled'],
  in_testing: ['in_progress', 'done', 'on_hold', 'cancelled'],
  on_hold: ['waiting_list', 'planned', 'in_progress', 'cancelled'],
  done: [],
  cancelled: [],
};

// Classification interfaces (from API)
interface ClassificationType {
  id: string;
  name: string;
  is_active: boolean;
}
interface ClassificationCategory {
  id: string;
  name: string;
  is_active: boolean;
}
interface ClassificationStream {
  id: string;
  name: string;
  category_id: string;
  is_active: boolean;
}

function formatDate(locale: string, value?: string | null) {
  return formatShortDate(value, locale, { year: 'always' }) || null;
}

/** The preview of a new project (`CreationPreview`) is out of reach: its handlers never run. */
const ignoreDraftChange = () => undefined;
const ignoreDraftRefetch = async () => undefined;

const ProjectTimelineTab = React.lazy(() => import('./workspace/project/ProjectTimelineTab'));
const ProjectScoringTab = React.lazy(() => import('./workspace/project/ProjectScoringTab'));
const ProjectEffortTab = React.lazy(() => import('./workspace/project/ProjectEffortTab'));
const ProjectTasksPanel = React.lazy(() => import('./editors/ProjectTasksPanel'));
const ProjectActivityTab = React.lazy(() => import('./workspace/project/ProjectActivityTab'));
const PortfolioRelationsTab = React.lazy(() => import('./workspace/PortfolioRelationsTab'));
const ProjectKnowledgeTab = React.lazy(() => import('./workspace/project/ProjectKnowledgeTab'));
const CostsTab = React.lazy(() => import('./workspace/CostsTab'));
const historyTab = retryableLazy(() => import('../../components/history/RecordHistoryTab'));
const HistoryTab = historyTab.Component;

export default function ProjectWorkspacePage() {
  const { t } = useTranslation(['portfolio', 'common', 'errors']);
  const dialogs = useKanapDialogs();
  const locale = useLocale();
  const theme = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasLevel, profile } = useAuth();
  const { tenantSlug } = useTenant();
  const { addToRecent } = useRecentlyViewed();
  const inlineImageTenantSlug = resolveInlineImageTenantSlug(tenantSlug, window.location.hostname);

  const idParam = String(params.id || '');
  const isCreate = idParam === 'new';
  const id = idParam;
  const rawRouteTab = (params.tab as RouteTabKey | undefined) || 'summary';
  // The Costs tab shows to whoever holds the costs right; its address leads others to the summary.
  const canViewCosts = hasLevel('portfolio_costs', 'reader');
  // The roadmap shows a project to whoever reads the planning and the projects, in a status it reads.
  const canSeeRoadmap = hasLevel('portfolio_planning', 'reader') && hasLevel('portfolio_projects', 'reader');
  const routeTab: TabKey = PROJECT_TAB_KEYS.includes(rawRouteTab as TabKey) && (rawRouteTab !== 'costs' || canViewCosts)
    ? (rawRouteTab as TabKey)
    : 'summary';
  // `/team` (a former address, and the roadmap's link to complete a team) opens the summary with
  // the properties panel on its contributors: the intent rides the redirect in the history state.
  const propertyPanelFocusSection = rawRouteTab === 'team' || (location.state as { focus?: string } | null)?.focus === 'team'
    ? 'team' as const
    : null;
  const initialDrawerOpenRef = React.useRef<boolean | undefined>(propertyPanelFocusSection ? true : undefined);
  const projectInclude = React.useMemo(() => getProjectWorkspaceInclude(routeTab), [routeTab]);
  const tabs = React.useMemo<Array<{ key: TabKey; label: string }>>(() => [
    { key: 'summary', label: t('portfolio:labels.summary') },
    { key: 'tasks', label: t('portfolio:labels.tasks') },
    { key: 'timeline', label: t('portfolio:labels.timeline') },
    { key: 'effort', label: t('portfolio:labels.progress') },
    ...(canViewCosts ? [{ key: 'costs' as const, label: t('portfolio:labels.costs') }] : []),
    { key: 'scoring', label: t('portfolio:labels.scoring') },
    { key: 'relations', label: t('portfolio:labels.relations') },
    { key: 'knowledge', label: t('portfolio:labels.knowledge') },
    { key: RECORD_HISTORY_TAB_KEY, label: t('portfolio:labels.history') },
  ], [canViewCosts, t]);
  const statusOptions = React.useMemo(() => getProjectStatusOptions(t), [t]);
  const originLabels = React.useMemo<Record<string, string>>(() => ({
    standard: t('portfolio:workspace.project.origin.standard'),
    fast_track: t('portfolio:workspace.project.origin.fastTrack'),
    legacy: t('portfolio:workspace.project.origin.legacy'),
  }), [t]);

  React.useEffect(() => {
    if (rawRouteTab !== routeTab) {
      navigate(`/portfolio/projects/${id}/summary${location.search}`, { replace: true, state: rawRouteTab === 'team' ? { focus: 'team' } : undefined });
      return;
    }
    if (isCreate && rawRouteTab !== 'summary') {
      navigate(`/portfolio/projects/${id}/summary${location.search}`, { replace: true });
    }
  }, [id, isCreate, location.search, navigate, rawRouteTab, routeTab]);

  // Fetch project data
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['portfolio-project', id, projectInclude],
    queryFn: async () => {
      const res = await api.get(`/portfolio/projects/${id}`, { params: { include: projectInclude } });
      return res.data;
    },
    enabled: !isCreate,
    // Keep the previous project on screen while the next one loads (prev/next,
    // deep-link) so the workspace never blanks to a full-page loading bar.
    placeholderData: (previousData) => previousData,
  });

  // Track recently viewed
  React.useEffect(() => {
    if (data?.id && data?.name) {
      addToRecent('project', data.id, data.name, data.item_number ? `PRJ-${data.item_number}` : undefined);
    }
  }, [data?.id, data?.name, data?.item_number, addToRecent]);

  // Browser tab title
  useRecordTitle(data?.item_number && data?.name ? `PRJ-${data.item_number} ${data.name}` : null);

  const projectMatchesCurrentRoute = React.useMemo(() => {
    const raw = String(idParam || '').trim();
    if (!data || !raw) return false;
    if (data.id && raw.toLowerCase() === String(data.id).toLowerCase()) return true;
    if (data.item_number != null && raw === String(data.item_number)) return true;
    if (data.item_number != null && raw.toUpperCase() === formatItemRef('project', data.item_number)) return true;
    return false;
  }, [data?.id, data?.item_number, idParam]);
  // The project's own reads (effort, timeline) are keyed by its uuid, never by the address: the
  // gestures that change them elsewhere (a lead, the team, a task moved to another project) invalidate
  // them by the uuid they know, and the address is the reference (`PRJ-7`).
  const loadedProjectId: string | undefined = !isCreate && projectMatchesCurrentRoute && data?.id ? String(data.id) : undefined;
  // The editors are keyed by project: the same key through the move from a legacy address to the reference.
  const recordKey = useRecordEditorKey('portfolio-project', id, [projectInclude]);

  // A legacy address (a uuid, `prj-3`, `3`) becomes the project's reference through the router, tab, query
  // and hash kept: the project read is put under the reference's entry first, so the page shows it at once
  // (one quiet refresh follows) and the editors stay mounted (`recordKey`). Back and reload then show the reference.
  React.useEffect(() => {
    if (isCreate || !data?.item_number || !projectMatchesCurrentRoute) return;
    const reference = formatItemRef('project', data.item_number);
    if (id === reference) return;
    queryClient.setQueryData(['portfolio-project', reference, projectInclude], data);
    navigate(`${buildItemPath('project', reference)}${params.tab ? `/${params.tab}` : ''}${location.search}${location.hash}`, { replace: true });
  }, [data, id, isCreate, location.hash, location.search, navigate, params.tab, projectInclude, queryClient, projectMatchesCurrentRoute]);

  // Fetch classification data (types, categories, streams)
  const { data: classificationData, isError: classificationFailed } = useQuery({
    queryKey: ['portfolio-classification'],
    queryFn: async () => {
      const res = await api.get('/portfolio/classification/all');
      return res.data as {
        sources: ClassificationType[];
        categories: ClassificationCategory[];
        streams: ClassificationStream[];
      };
    },
  });

  const canReadPortfolioEvaluationSettings = hasLevel('portfolio_settings', 'reader')
    || hasLevel('portfolio_requests', 'reader')
    || hasLevel('portfolio_projects', 'reader');

  // Fetch portfolio settings for mandatory bypass
  const { data: portfolioSettings } = useQuery({
    queryKey: ['portfolio-settings'],
    queryFn: async () => {
      const res = await api.get('/portfolio/settings');
      return res.data as { mandatory_bypass_enabled: boolean };
    },
    enabled: canReadPortfolioEvaluationSettings,
  });

  // Fetch task time summary for progress breakdown
  const { data: taskTimeSummary } = useQuery({
    queryKey: ['portfolio-project-task-time', loadedProjectId],
    queryFn: async () => {
      const res = await api.get(`/portfolio/projects/${loadedProjectId}/tasks/time-summary`);
      return res.data as { it_hours: number; business_hours: number; total_hours: number };
    },
    enabled: !!loadedProjectId && routeTab === 'effort',
  });

  // Fetch task time entries for Time Log display
  const { data: taskTimeEntries = [] } = useQuery({
    queryKey: ['portfolio-project-task-time-entries', loadedProjectId],
    queryFn: async () => {
      const res = await api.get(`/portfolio/projects/${loadedProjectId}/tasks/time-entries`);
      return res.data as any[];
    },
    enabled: !!loadedProjectId && routeTab === 'effort',
  });

  // Fetch effort allocations for IT
  const { data: itAllocationData, refetch: refetchItAlloc } = useQuery({
    queryKey: ['project-effort-allocations', loadedProjectId, 'it'],
    queryFn: async () => {
      const res = await api.get(`/portfolio/projects/${loadedProjectId}/effort-allocations/it`);
      return res.data as EffortAllocationData;
    },
    enabled: !!loadedProjectId && routeTab === 'effort',
  });

  // Fetch effort allocations for Business
  const { data: businessAllocationData, refetch: refetchBusinessAlloc } = useQuery({
    queryKey: ['project-effort-allocations', loadedProjectId, 'business'],
    queryFn: async () => {
      const res = await api.get(`/portfolio/projects/${loadedProjectId}/effort-allocations/business`);
      return res.data as EffortAllocationData;
    },
    enabled: !!loadedProjectId && routeTab === 'effort',
  });

  const sources = classificationData?.sources?.filter((t) => t.is_active) || [];
  const categories = classificationData?.categories?.filter((c) => c.is_active) || [];
  const streams = classificationData?.streams?.filter((s) => s.is_active) || [];

  const [form, setForm] = React.useState<any>(isCreate ? { origin: 'fast_track' } : {});
  const [dirty, setDirty] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [statusDialogOpen, setStatusDialogOpen] = React.useState(false);
  const [pendingStatus, setPendingStatus] = React.useState<string | null>(null);
  const scoringEditorRef = React.useRef<ScoringEditorHandle>(null);
  const scoringAutosaveTimerRef = React.useRef<number | null>(null);
  const scoringAutosaveInFlightRef = React.useRef(false);
  const [scoringDirty, setScoringDirty] = React.useState(false);
  const purposeEditorRef = React.useRef<IntegratedDocumentEditorHandle>(null);
  const [purposeDirty, setPurposeDirty] = React.useState(false);
  const classificationTouchedRef = React.useRef({
    source_id: false,
    category_id: false,
    stream_id: false,
    company_id: false,
  });
  const defaultsAppliedRef = React.useRef(false);
  const { data: classificationDefaults, isLoading: classificationDefaultsLoading } = useClassificationDefaults();

  const canManage = hasLevel('portfolio_projects', 'manager');
  // Tasks, time and managed documents: the project read says whether the server lets this person
  // contribute to this project (a Business Contributor only to the projects they take part in).
  const canContributeToProject = isCreate
    ? hasLevel('portfolio_projects', 'contributor')
    : data?.can_contribute === true;
  const canProjectAdmin = hasLevel('portfolio_projects', 'admin');
  const projectDependenciesCount = Array.isArray(form?.dependencies) ? form.dependencies.length : 0;
  const projectTasksCountQuery = useQuery({
    queryKey: ['project-workspace-tasks-count', form?.id],
    queryFn: () => fetchProjectTasksCount(form.id),
    enabled: !isCreate && !!form?.id,
  });
  const relationsBadge = usePortfolioRelationsBadge('project', !isCreate ? form?.id : undefined, projectDependenciesCount);
  const projectKnowledgeContextQuery = useQuery<{ total?: number }>({
    queryKey: ['entity-knowledge-context', 'projects', form?.id],
    queryFn: async () => {
      const res = await api.get(`/portfolio/projects/${form.id}/knowledge-context`);
      return res.data;
    },
    enabled: !isCreate && !!form?.id,
  });

  React.useEffect(() => {
    // For an existing item, keep the current form until the new data syncs in
    // (effect below) so the header/actions don't blank between items. Only the
    // create skeleton needs an explicit reset.
    if (isCreate) setForm({ origin: 'fast_track' });
    setDirty(false);
    setScoringDirty(false);
    setPurposeDirty(false);
    setSaveError(null);
    if (scoringAutosaveTimerRef.current !== null) {
      window.clearTimeout(scoringAutosaveTimerRef.current);
      scoringAutosaveTimerRef.current = null;
    }
    scoringAutosaveInFlightRef.current = false;
    scoringEditorRef.current?.reset?.();
    void purposeEditorRef.current?.reset?.();
  }, [recordKey, isCreate]);

  React.useEffect(() => () => {
    if (scoringAutosaveTimerRef.current !== null) {
      window.clearTimeout(scoringAutosaveTimerRef.current);
    }
  }, []);

  // Sync form with loaded data
  React.useEffect(() => {
    if (data && !isCreate) {
      setForm({ ...data });
    }
  }, [data, isCreate]);

  React.useEffect(() => {
    if (!isCreate) return;
    classificationTouchedRef.current = {
      source_id: false,
      category_id: false,
      stream_id: false,
      company_id: false,
    };
    defaultsAppliedRef.current = false;
  }, [isCreate, id]);

  const updateManagedDocDraft = React.useCallback((patch: any) => {
    if (isCreate) {
      setDirty(true);
    }
    setForm((prev: any) => ({ ...prev, ...patch }));
  }, [isCreate]);

  const applyPanelLocalUpdate = React.useCallback((updater: (prev: any) => any) => {
    setForm((prev: any) => updater(prev || {}));
  }, []);

  /**
   * The project read again, and the form put back to it: a refused write leaves the stored project
   * unchanged, so the read returns the same data and the form would keep the refused value.
   */
  const reloadForm = React.useCallback(async () => {
    const result = await refetch();
    if (result.data) setForm({ ...result.data });
    return result;
  }, [refetch]);

  const persistPanelPatch = React.useCallback(async (patch: Record<string, any>) => {
    if (!isCreate && !canManage) {
      setSaveError(t('portfolio:workspace.project.messages.permissionSavePanel'));
      await refetch();
      return;
    }

    setForm((prev: any) => ({ ...prev, ...patch }));

    if (isCreate) {
      setDirty(true);
      return;
    }

    setSaveError(null);
    try {
      await api.patch(`/portfolio/projects/${id}`, patch);
      queryClient.setQueriesData({ queryKey: ['portfolio-project', id] }, (old: any) => (
        old ? { ...old, ...patch } : old
      ));
      queryClient.invalidateQueries({ queryKey: ['portfolio-projects'] });
      // The planned dates (Timeline tab) and the IT lead change the costs, which the Costs tab reads.
      queryClient.invalidateQueries({ queryKey: ['portfolio-costs'] });
    } catch (error) {
      setSaveError(getApiErrorMessage(error, t, t('portfolio:workspace.project.messages.savePanelFailed')));
      await reloadForm();
    }
  }, [canManage, id, isCreate, queryClient, refetch, reloadForm, t]);

  /**
   * The costs and the History after a write that moves the status, the dates, the effort or the
   * progress: the move to In progress may freeze the budget, which both show.
   */
  const refreshCosts = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['portfolio-costs'] });
    // The History tab reads the project by its uuid.
    if (loadedProjectId) void queryClient.invalidateQueries({ queryKey: recordHistoryQueryKey('portfolio_projects', loadedProjectId) });
  }, [loadedProjectId, queryClient]);

  const handleAddDependency = React.useCallback(async (target: DependencyTarget) => {
    const projectId = form?.id;
    if (!projectId) return;

    setSaveError(null);
    setForm((prev: any) => ({
      ...prev,
      dependencies: [
        ...(Array.isArray(prev?.dependencies) ? prev.dependencies : []),
        {
          id: `optimistic:${target.type}:${target.id}`,
          target_type: target.type,
          target_id: target.id,
          target_name: target.name,
          target_status: '',
        },
      ],
    }));

    try {
      await api.post(`/portfolio/projects/${projectId}/dependencies`, {
        target_type: target.type,
        target_id: target.id,
      });
      queryClient.invalidateQueries({ queryKey: ['portfolio-projects'] });
    } catch (error) {
      setSaveError(getApiErrorMessage(error, t, t('portfolio:workspace.project.messages.savePanelFailed')));
      await refetch();
    }
  }, [form?.id, queryClient, refetch, t]);

  const handleRemoveDependency = React.useCallback(async (targetType: 'request' | 'project', targetId: string) => {
    const projectId = form?.id;
    if (!projectId) return;

    setSaveError(null);
    setForm((prev: any) => ({
      ...prev,
      dependencies: (Array.isArray(prev?.dependencies) ? prev.dependencies : []).filter(
        (dep: any) => !(dep?.target_type === targetType && dep?.target_id === targetId),
      ),
    }));

    try {
      await api.delete(`/portfolio/projects/${projectId}/dependencies/${targetType}/${targetId}`);
      queryClient.invalidateQueries({ queryKey: ['portfolio-projects'] });
    } catch (error) {
      setSaveError(getApiErrorMessage(error, t, t('portfolio:workspace.project.messages.savePanelFailed')));
      await refetch();
    }
  }, [form?.id, queryClient, refetch, t]);

  // The classification a new project takes from the tenant's defaults (source, category, stream,
  // company), on the fields the person has not set: what the create sends besides the name.
  const withClassificationDefaults = React.useCallback((prev: any) => {
    const next = { ...(prev || {}) } as any;
    const isUnset = (value: any) => value === undefined || value === null || value === '';
    let changed = false;

    const applyField = (
      field: 'source_id' | 'category_id' | 'company_id',
      value: string | null,
    ) => {
      if (!value) return;
      if (classificationTouchedRef.current[field]) return;
      if (!isUnset(next[field])) return;
      next[field] = value;
      changed = true;
    };

    applyField('source_id', classificationDefaults?.source_id ?? null);
    applyField('category_id', classificationDefaults?.category_id ?? null);
    applyField('company_id', classificationDefaults?.company_id ?? null);

    const defaultStreamId = classificationDefaults?.stream_id ?? null;
    if (
      defaultStreamId &&
      !classificationTouchedRef.current.stream_id &&
      isUnset(next.stream_id)
    ) {
      const effectiveCategory = isUnset(next.category_id) ? null : next.category_id;
      const stream = streams.find((s) => s.id === defaultStreamId);
      const matchesCategory = !stream || !effectiveCategory || stream.category_id === effectiveCategory;
      if (matchesCategory) {
        next.stream_id = defaultStreamId;
        changed = true;
      }
    }

    return changed ? next : prev;
  }, [classificationDefaults, streams]);
  // The defaults are read (or could not be): a title committed before waits for this.
  const classificationReady = !classificationDefaultsLoading && (!!classificationData || classificationFailed);

  React.useEffect(() => {
    if (!isCreate || defaultsAppliedRef.current || classificationDefaultsLoading) return;
    if (!classificationData) return;
    setForm(withClassificationDefaults);
    defaultsAppliedRef.current = true;
  }, [
    isCreate,
    classificationDefaultsLoading,
    classificationData,
    withClassificationDefaults,
  ]);

  const handleSave = async (): Promise<boolean> => {
    setSaveError(null);
    if (isCreate) return false;
    try {
      if (!canManage && (dirty || scoringDirty)) {
        setSaveError(t('portfolio:workspace.project.messages.permissionSaveWorkspace'));
        return false;
      }

      if (canManage) {
        const projectPayload = { ...form };
        delete projectPayload.purpose;
        // The loaded record still carries these dates. The API refuses them: the status sets them.
        delete projectPayload.actual_start;
        delete projectPayload.actual_end;
        await api.patch(`/portfolio/projects/${id}`, projectPayload);

        // Save scoring editor data if dirty.
        if (scoringEditorRef.current?.isDirty()) {
          await scoringEditorRef.current.save();
        }
      }

      if (purposeEditorRef.current?.isDirty()) {
        const ok = await purposeEditorRef.current.save();
        if (!ok) return false;
      }

      setDirty(false);
      setScoringDirty(false);
      setPurposeDirty(false);
      await refetch();
      queryClient.invalidateQueries({ queryKey: ['portfolio-projects'] });
      // The dates, the effort and the progress saved here change the costs.
      refreshCosts();
      return true;
    } catch (error) {
      setSaveError(getApiErrorMessage(error, t, t('portfolio:workspace.project.messages.saveFailed')));
      return false;
    }
  };

  const handleScoringAutosave = React.useCallback(async () => {
    if (isCreate || !canManage) {
      return;
    }
    if (scoringAutosaveInFlightRef.current) {
      return;
    }
    const editor = scoringEditorRef.current;
    if (!editor?.isDirty()) {
      setScoringDirty(false);
      return;
    }

    scoringAutosaveInFlightRef.current = true;
    setSaveError(null);
    try {
      const nextScore = await editor.save();
      const scoringPatch = {
        ...editor.getSnapshot(),
        priority_score: nextScore,
      };
      setForm((prev: any) => ({ ...prev, ...scoringPatch }));
      setScoringDirty(false);
      queryClient.setQueriesData({ queryKey: ['portfolio-project', id] }, (old: any) => (
        old ? { ...old, ...scoringPatch } : old
      ));
      queryClient.invalidateQueries({ queryKey: ['portfolio-projects'] });
    } catch (error) {
      setSaveError(getApiErrorMessage(error, t, t('portfolio:workspace.project.messages.saveFailed')));
    } finally {
      scoringAutosaveInFlightRef.current = false;
    }
  }, [canManage, id, isCreate, queryClient, t]);

  React.useEffect(() => {
    if (scoringAutosaveTimerRef.current !== null) {
      window.clearTimeout(scoringAutosaveTimerRef.current);
      scoringAutosaveTimerRef.current = null;
    }
    if (!scoringDirty || isCreate || !canManage) return;

    scoringAutosaveTimerRef.current = window.setTimeout(() => {
      scoringAutosaveTimerRef.current = null;
      void handleScoringAutosave();
    }, 900);

    return () => {
      if (scoringAutosaveTimerRef.current !== null) {
        window.clearTimeout(scoringAutosaveTimerRef.current);
        scoringAutosaveTimerRef.current = null;
      }
    };
  }, [canManage, handleScoringAutosave, isCreate, scoringDirty]);

  const handleReset = async () => {
    if (data) {
      setForm({ ...data });
    } else {
      setForm(isCreate ? { origin: 'fast_track' } : {});
    }
    setDirty(false);
    setScoringDirty(false);
    setPurposeDirty(false);
    setSaveError(null);
    scoringEditorRef.current?.reset?.();
    await purposeEditorRef.current?.reset?.();
    classificationTouchedRef.current = {
      source_id: false,
      category_id: false,
      stream_id: false,
      company_id: false,
    };
    defaultsAppliedRef.current = false;
  };

  // Handle status change - show dialog for decision logging
  const handleStatusChange = React.useCallback((newStatus: string) => {
    if (newStatus === form?.status) return;
    setPendingStatus(newStatus);
    setStatusDialogOpen(true);
  }, [form?.status]);

  const handleStatusDialogConfirm = React.useCallback(async (options: {
    isDecision: boolean;
    outcome?: string;
    context?: string;
    rationale?: string;
  }) => {
    if (!pendingStatus) return;

    setStatusDialogOpen(false);
    setSaveError(null);

    try {
      await api.patch(`/portfolio/projects/${id}`, {
        status: pendingStatus,
        is_decision: options.isDecision,
        decision_outcome: options.outcome,
        decision_context: options.context,
        decision_rationale: options.rationale,
      });
      await refetch();
      queryClient.invalidateQueries({ queryKey: ['portfolio-projects'] });
      refreshCosts();
    } catch (error) {
      setSaveError(getApiErrorMessage(error, t, t('portfolio:workspace.project.messages.updateStatusFailed')));
    } finally {
      setPendingStatus(null);
    }
  }, [id, pendingStatus, refetch, queryClient, t, refreshCosts]);

  const handleStatusDialogCancel = React.useCallback(() => {
    setStatusDialogOpen(false);
    setPendingStatus(null);
  }, []);

  const handleAddComment = React.useCallback(async (data: {
    content: string;
    context: string | null;
    is_decision: boolean;
    decision_outcome?: string;
    new_status?: string;
  }) => {
    await api.post(`/portfolio/projects/${id}/comments`, data);
    await refetch();
    queryClient.invalidateQueries({ queryKey: ['portfolio-projects'] });
    // A decision may carry a new status.
    if (data.new_status) refreshCosts();
  }, [id, refetch, queryClient, refreshCosts]);

  const handleUpdateComment = React.useCallback(async (activityId: string, content: string) => {
    await api.patch(`/portfolio/projects/${id}/comments/${activityId}`, { content });
    await refetch();
    queryClient.invalidateQueries({ queryKey: ['portfolio-projects'] });
  }, [id, refetch, queryClient]);

  // Handle inline image upload for rich text fields
  const handleImageUpload = React.useCallback(async (file: File, sourceField: string): Promise<string> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('source_field', sourceField);
    const res = await api.post<{ id: string }>(`/portfolio/projects/${id}/attachments/inline`, formData);
    return buildInlineImageUrl(`/portfolio/projects/inline/${inlineImageTenantSlug}/${res.data.id}`);
  }, [id, inlineImageTenantSlug]);

  const handleImageUrlImport = React.useCallback(async (sourceUrl: string, sourceField: string): Promise<string> => {
    const res = await api.post<{ id: string }>(`/portfolio/projects/${id}/attachments/inline/import`, {
      source_field: sourceField,
      source_url: sourceUrl,
    });
    return buildInlineImageUrl(`/portfolio/projects/inline/${inlineImageTenantSlug}/${res.data.id}`);
  }, [id, inlineImageTenantSlug]);

  const onTabChange = async (_: React.SyntheticEvent, nextValue: TabKey) => {
    if (isCreate && nextValue !== 'summary') return;
    if (hasUnsavedChanges) {
      const proceed = await dialogs.confirm(unsavedConfirm(t, 'saveAndSwitch'));
      if (proceed) {
        void handleSave().then((ok) => {
          if (ok) navigate(`/portfolio/projects/${id}/${nextValue}?${searchParams.toString()}`);
        });
        return;
      } else {
        void handleReset();
      }
    }
    navigate(`/portfolio/projects/${id}/${nextValue}?${searchParams.toString()}`);
  };

  const hasPageDirtyChanges = dirty || scoringDirty;
  const hasUnsavedChanges = hasPageDirtyChanges || purposeDirty;

  const listContextParams = React.useMemo(() => {
    const sp = new URLSearchParams();
    const sort = searchParams.get('sort');
    const q = searchParams.get('q');
    const projectScope = searchParams.get('projectScope');
    const involvedUserId = searchParams.get('involvedUserId');
    const involvedTeamId = searchParams.get('involvedTeamId');
    if (sort) sp.set('sort', sort);
    if (q) sp.set('q', q);
    carryListFilters(sp, searchParams);
    if (projectScope) sp.set('projectScope', projectScope);
    if (involvedUserId) sp.set('involvedUserId', involvedUserId);
    if (involvedTeamId) sp.set('involvedTeamId', involvedTeamId);
    return sp;
  }, [searchParams]);

  const taskWorkspaceContextParams = React.useMemo(() => {
    const sp = new URLSearchParams();
    const sort = searchParams.get('sort');
    const q = searchParams.get('q');
    const filters = searchParams.get('filters');
    const projectScope = searchParams.get('projectScope');
    const involvedUserId = searchParams.get('involvedUserId');
    const involvedTeamId = searchParams.get('involvedTeamId');
    // The project by its reference (`PRJ-3`), as its own address names it.
    sp.set('projectId', projectMatchesCurrentRoute && data?.item_number ? formatItemRef('project', data.item_number) : (form?.id || id));
    if (sort) sp.set('projectSort', sort);
    if (q) sp.set('projectQ', q);
    if (filters) sp.set('projectFilters', filters);
    if (projectScope) sp.set('projectScope', projectScope);
    if (involvedUserId) sp.set('projectInvolvedUserId', involvedUserId);
    if (involvedTeamId) sp.set('projectInvolvedTeamId', involvedTeamId);
    sp.set('projectTab', routeTab || 'tasks');
    return sp;
  }, [data?.item_number, form?.id, id, projectMatchesCurrentRoute, routeTab, searchParams]);

  const navigateWithTaskWorkspaceContext = React.useCallback((path: string) => {
    if (!path.startsWith('/portfolio/tasks/')) {
      navigate(path);
      return;
    }
    const [pathname, search = ''] = path.split('?');
    const sp = new URLSearchParams(search);
    taskWorkspaceContextParams.forEach((value, key) => {
      if (!sp.has(key)) sp.set(key, value);
    });
    const qs = sp.toString();
    navigate(`${pathname}${qs ? `?${qs}` : ''}`);
  }, [navigate, taskWorkspaceContextParams]);

  // Navigation for prev/next
  const sort = searchParams.get('sort') || 'priority_score:DESC';
  const q = searchParams.get('q') || '';
  const filters = searchParams.get('filters') || '';
  const involvedUserId = searchParams.get('involvedUserId') || undefined;
  const involvedTeamId = searchParams.get('involvedTeamId') || undefined;
  // Opened from the list (it always sets its scope): its status filter alone decides, as on the list.
  const fromList = searchParams.has('projectScope');
  const navExtraParams = React.useMemo(() => {
    const params: Record<string, string | undefined> = {};
    if (involvedUserId) params.involvedUserId = involvedUserId;
    if (involvedTeamId) params.involvedTeamId = involvedTeamId;
    if (fromList) params.status = 'all';
    return Object.keys(params).length > 0 ? params : undefined;
  }, [involvedUserId, involvedTeamId, fromList]);
  const navCurrentId = projectMatchesCurrentRoute ? data?.id || '' : '';
  const nav = useProjectNav({ id: navCurrentId, sort, q, filters, extraParams: navExtraParams });
  const { total, index, hasPrev, hasNext, prevId, nextId } = isCreate
    ? { total: 0, index: 0, hasPrev: false, hasNext: false, prevId: null as any, nextId: null as any }
    : nav;

  const confirmAndNavigate = React.useCallback(async (targetId: string | null) => {
    if (!targetId) return;
    if (hasUnsavedChanges) {
      const proceed = await dialogs.confirm(unsavedConfirm(t, 'saveAndLeave'));
      if (proceed) {
        const ok = await handleSave();
        if (!ok) return;
      } else {
        await handleReset();
      }
    }
    const qs = listContextParams.toString();
    navigate(`/portfolio/projects/${targetId}/${routeTab}${qs ? `?${qs}` : ''}`);
  }, [dialogs, handleSave, handleReset, hasUnsavedChanges, listContextParams, navigate, routeTab, t]);

  const listPath = React.useMemo(() => {
    const qs = listContextParams.toString();
    return `/portfolio/projects${qs ? `?${qs}` : ''}`;
  }, [listContextParams]);
  // Where the creation started: a new project left empty, or cancelled, goes back there.
  const creationReturn = useCreationReturn(listPath);
  const creation = useRecordCreation({
    family: 'projects',
    apiBase: '/portfolio/projects',
    recordId: !isCreate && projectMatchesCurrentRoute ? data?.id ?? null : null,
    listPath,
    recordLabel: t('portfolio:workspace.project.creation.record'),
    queryKeyPrefixes: ['portfolio-projects'],
    onError: setSaveError,
  });
  // "Cancel" counts what was written: a purpose still typed is saved first.
  const cancelCreation = React.useCallback(async () => {
    if (purposeEditorRef.current?.isDirty() && !(await purposeEditorRef.current.save())) return;
    await creation.cancelCreation();
  }, [creation]);
  // The name committed in the header creates the project at once, with the classification
  // defaults the form would have sent (once they are read); the page moves to it, every tab open,
  // with Done and Cancel.
  const titleCreation = useTitleCreation<{ id: string; item_number: number }>({
    isCreate,
    requiredMessage: t('common:creation.titleRequired'),
    ready: classificationReady,
    post: async (name) => (await api.post('/portfolio/projects', { ...withClassificationDefaults(form), origin: 'fast_track', name })).data,
    onCreated: (created, token) => {
      void queryClient.invalidateQueries({ queryKey: ['portfolio-projects'], refetchType: 'none' });
      creation.startCreation({ recordId: created.id, token, returnTo: creationReturn });
      const reference = formatItemRef('project', created.item_number);
      // The page keeps its header while the full project loads. The header is not the project (no
      // `can_contribute`, which opens the purpose for typing): stale at once, so the page reads it.
      queryClient.setQueryData(['portfolio-project', reference, getProjectWorkspaceInclude('summary')], { activities: [], ...created }, { updatedAt: 0 });
      const qs = searchParams.toString();
      navigate(`/portfolio/projects/${reference}/summary${qs ? `?${qs}` : ''}`, { replace: true });
    },
    errorMessage: (err) => getApiErrorMessage(err, t, t('portfolio:workspace.project.messages.saveFailed')),
    onStart: () => setSaveError(null),
  });

  const closeWorkspace = React.useCallback(async () => {
    // A new project left before it has a name goes back where the creation started.
    if (isCreate) {
      navigate(creationReturn);
      return;
    }
    if (hasUnsavedChanges) {
      const proceed = await dialogs.confirm(unsavedConfirm(t, 'saveAndLeave'));
      if (proceed) {
        const ok = await handleSave();
        if (!ok) return;
      } else {
        await handleReset();
      }
    }
    navigate(listPath);
  }, [creationReturn, dialogs, handleSave, handleReset, hasUnsavedChanges, isCreate, listPath, navigate, t]);

  // Create on the new page, where the title is the only field; Done on a project being created: what
  // is still being typed is saved, then the project is kept and closed.
  const createAction = React.useCallback(async () => {
    if (isCreate) {
      titleCreation.create();
      return;
    }
    if (purposeEditorRef.current?.isDirty() && !(await purposeEditorRef.current.save())) return;
    if (hasUnsavedChanges && !(await handleSave())) return;
    creation.finishCreation();
  }, [creation, handleSave, hasUnsavedChanges, isCreate, titleCreation]);

  const statusLabel = form?.status ? getProjectStatusLabel(t, form.status) : '';
  const statusColor = (PROJECT_STATUS_COLORS[form?.status] || 'default') as 'default' | 'primary' | 'secondary' | 'success' | 'error' | 'warning' | 'info';
  const statusDotColor = getDotColor(statusColor, theme.palette.mode);
  const statusMenuOptions = statusOptions.map((option) => {
    const optionColor = (PROJECT_STATUS_COLORS[option.value] || 'default') as 'default' | 'primary' | 'secondary' | 'success' | 'error' | 'warning' | 'info';
    return {
      ...option,
      color: getDotColor(optionColor, theme.palette.mode),
    };
  });
  const projectReference = data?.item_number ? `PRJ-${data.item_number}` : null;
  const scoreColor = getScoreColor(Number(form?.priority_score || 0), theme.palette.mode);
  const plannedEndLabel = formatDate(locale, form?.planned_end);
  const sourceRequest = Array.isArray(form?.source_requests) ? form.source_requests[0] : null;
  const sourceRequestReference = sourceRequest?.item_number
    ? `REQ-${sourceRequest.item_number}`
    : null;
  const originLabel = originLabels[form?.origin] || form?.origin || '';
  if (!isCreate && isLoading && !data) {
    return (
      <Box sx={{ p: 2 }}>
        <LinearProgress sx={{ mb: 2 }} />
        <Typography variant="body2" color="text.secondary">
          {t('portfolio:workspace.project.messages.loading')}
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <PortfolioDetailWorkspaceShell
        notices={(error || saveError) ? (
          <>
            {!!error && <Alert severity="error">{t('portfolio:workspace.project.messages.loadFailed')}</Alert>}
            {!!saveError && <Alert severity="error">{saveError}</Alert>}
          </>
        ) : undefined}
        activeTab={routeTab}
        tabs={tabs.map((tab) => ({
          ...tab,
          badge: tab.key === 'tasks'
            ? projectTasksCountQuery.data ?? 0
            : tab.key === 'relations'
              ? relationsBadge ?? 0
              : tab.key === 'knowledge'
                ? Number(projectKnowledgeContextQuery.data?.total || 0)
                : undefined,
          disabled: isCreate && tab.key !== 'summary',
        }))}
        onTabChange={(nextTab) => onTabChange(null as any, nextTab as TabKey)}
        drawerStorageKey="kanap.project.drawerOpen"
        initialDrawerOpen={initialDrawerOpenRef.current}
        backLabel={t('portfolio:projects.backToList')}
        onBack={() => { void closeWorkspace(); }}
        itemReference={projectReference}
        onCopyReference={projectReference ? () => { void navigator.clipboard?.writeText(projectReference); } : undefined}
        title={isCreate ? '' : form?.name || ''}
        titleFallback={isCreate ? t('portfolio:workspace.project.title.new') : t('portfolio:workspace.project.title.fallback')}
        canEditTitle={isCreate || canManage}
        onTitleSave={(value) => {
          if (isCreate) {
            titleCreation.commit(value);
            return;
          }
          void persistPanelPatch({ name: value });
        }}
        onTitleDraftChange={isCreate ? titleCreation.onTitleDraftChange : undefined}
        titleError={isCreate ? titleCreation.titleError : undefined}
        titleAutoEdit={isCreate}
        titleOnCancel={isCreate ? () => { void closeWorkspace(); } : undefined}
        titleFocusRequest={titleCreation.focusRequest}
        isCreate={isCreate}
        nav={!isCreate && total > 0 ? {
          currentIndex: index + 1,
          totalCount: total,
          hasPrev,
          hasNext,
          onPrev: () => { void confirmAndNavigate(prevId); },
          onNext: () => { void confirmAndNavigate(nextId); },
          previousLabel: t('portfolio:actions.previous'),
          nextLabel: t('portfolio:actions.next'),
        } : undefined}
        onSaveShortcut={hasUnsavedChanges ? () => { void handleSave(); } : undefined}
        metadata={isCreate ? (
          // The metadata of the project to be, dimmed like the rest, so the page does not move when it is created.
          <CreationPreview sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'inherit' }}>
            <PortfolioStatusMetadata
              value="waiting_list"
              label={getProjectStatusLabel(t, 'waiting_list')}
              color={getDotColor((PROJECT_STATUS_COLORS.waiting_list || 'default') as 'default', theme.palette.mode)}
              options={statusMenuOptions}
              onChange={ignoreDraftChange}
              disabled
            />
            <PortfolioProgressMetadata
              label={t('portfolio:workspace.project.summary.fields.executionProgress')}
              value={0}
            />
            <MetadataUserPicker
              label={t('portfolio:workspace.project.fields.itLead')}
              value={null}
              displayName={null}
              placeholder={t('portfolio:activity.history.values.itLeadMissing')}
              searchPlaceholder={t('portfolio:workspace.project.fields.itLead')}
              disabled
              onChange={ignoreDraftChange}
            />
            <PortfolioMetadataItem label={t('portfolio:workspace.project.fields.origin')}>
              {originLabels.fast_track || 'fast_track'}
            </PortfolioMetadataItem>
          </CreationPreview>
        ) : (
          <>
            {form?.status && (
              <PortfolioStatusMetadata
                value={form.status}
                label={statusLabel}
                color={statusDotColor}
                options={statusMenuOptions}
                onChange={handleStatusChange}
                disabled={!canManage}
              />
            )}
            <PortfolioScoreMetadata
              value={form?.priority_score}
              color={scoreColor}
              title={form?.priority_override ? t('portfolio:workspace.project.priority.overriddenTitle') : t('portfolio:workspace.project.priority.title')}
            />
            <PortfolioProgressMetadata
              label={t('portfolio:workspace.project.summary.fields.executionProgress')}
              value={form?.execution_progress}
            />
            <MetadataUserPicker
              label={t('portfolio:workspace.project.fields.itLead')}
              value={form?.it_lead_id || null}
              displayName={
                form?.it_lead_id && form?.it_lead?.id === form.it_lead_id
                  ? formatMetadataUserName(form.it_lead)
                  : null
              }
              placeholder={t('portfolio:activity.history.values.itLeadMissing')}
              searchPlaceholder={t('portfolio:workspace.project.fields.itLead')}
              disabled={!canManage}
              onChange={(value) => {
                void (async () => {
                  await persistPanelPatch({ it_lead_id: value });
                  await queryClient.invalidateQueries({ queryKey: ['project-effort-allocations', form.id, 'it'] });
                })();
              }}
            />
            {plannedEndLabel && (
              <PortfolioMetadataItem label={t('portfolio:workspace.project.fields.plannedEnd')}>
                {plannedEndLabel}
              </PortfolioMetadataItem>
            )}
            {originLabel && (
              <PortfolioMetadataItem
                label={t('portfolio:workspace.project.fields.origin')}
                onClick={sourceRequest?.id ? () => navigate(`${buildItemPath('request', itemAddress('request', sourceRequest))}/summary`) : undefined}
                title={sourceRequest?.id ? t('portfolio:workspace.project.origin.viewSourceRequest', { name: sourceRequest.name }) : undefined}
                mono={!!sourceRequestReference}
              >
                {sourceRequestReference || originLabel}
              </PortfolioMetadataItem>
            )}
          </>
        )}
        actions={(
          <>
            {!isCreate && !creation.beingCreated && canSeeRoadmap && form?.item_number && ROADMAP_STATUSES.includes(form?.status) && (
              <RoadmapLinkButton kind="project" reference={formatItemRef('project', form.item_number)} />
            )}
            {!isCreate && (
              <SendLinkButton
                itemType="project"
                itemId={form?.id || id}
                itemName={form?.name || t('portfolio:workspace.project.title.fallback')}
                itemNumber={form?.item_number}
              />
            )}
            {isCreate || creation.beingCreated ? (
              <CreationActions
                done={!isCreate}
                busy={creation.cancelling}
                writing={titleCreation.writing}
                onCreate={() => { void createAction(); }}
                onCancel={() => { if (isCreate) void closeWorkspace(); else void cancelCreation(); }}
              />
            ) : (
              <IconButton
                aria-label={t('common:buttons.close')}
                title={t('common:buttons.close')}
                onClick={() => { void closeWorkspace(); }}
                size="small"
              >
                <CloseIcon />
              </IconButton>
            )}
          </>
        )}
        properties={isCreate ? (
          <CreationPreview>
            <ProjectPropertyPanel
              canManage={canManage}
              categories={categories}
              form={{ status: 'waiting_list', ...form }}
              onCategoryChange={ignoreDraftChange}
              onCompanyChange={ignoreDraftChange}
              onLocalUpdate={ignoreDraftChange}
              onRefetch={ignoreDraftRefetch}
              onSourceChange={ignoreDraftChange}
              onStatusChange={ignoreDraftChange}
              onStreamChange={ignoreDraftChange}
              onUpdate={ignoreDraftChange}
              originLabels={originLabels}
              sources={sources}
              statusOptions={statusOptions}
              streams={streams}
              classification={classificationData}
            />
          </CreationPreview>
        ) : (
          <ProjectPropertyPanel
            canManage={canManage}
            categories={categories}
            form={form}
            focusSection={propertyPanelFocusSection}
            onCategoryChange={(value) => {
              classificationTouchedRef.current.category_id = true;
              classificationTouchedRef.current.stream_id = true;
              void persistPanelPatch({ category_id: value, stream_id: null });
            }}
            onCompanyChange={(value) => {
              classificationTouchedRef.current.company_id = true;
              // The department picker lists the company's departments only: another company
              // clears the department chosen in the old one, in the same save.
              const dropsDepartment = !!form?.department_id && (value || null) !== (form?.company_id || null);
              void persistPanelPatch(dropsDepartment ? { company_id: value, department_id: null } : { company_id: value });
            }}
            onLocalUpdate={applyPanelLocalUpdate}
            onRefetch={reloadForm}
            onSourceChange={(value) => {
              classificationTouchedRef.current.source_id = true;
              void persistPanelPatch({ source_id: value });
            }}
            onStatusChange={handleStatusChange}
            onStreamChange={(value) => {
              classificationTouchedRef.current.stream_id = true;
              void persistPanelPatch({ stream_id: value });
            }}
            onUpdate={(patch) => { void persistPanelPatch(patch); }}
            originLabels={originLabels}
            sources={sources}
            statusOptions={statusOptions}
            streams={streams}
            classification={classificationData}
          />
        )}
      >
        {isCreate && (
          <CreationPreview>
            <ProjectSummaryTab
              canEditManagedDocs={canContributeToProject}
              form={form}
              id={recordKey}
              isCreate
              onPurposeDirtyChange={ignoreDraftChange}
              onPurposeDraftChange={ignoreDraftChange}
              purposeEditorRef={purposeEditorRef}
            />
          </CreationPreview>
        )}
        {routeTab === 'summary' && !isCreate && (
          <Stack spacing={3}>
            <ProjectSummaryTab
              canEditManagedDocs={canContributeToProject}
              form={form}
              id={recordKey}
              isCreate={isCreate}
              onPurposeDirtyChange={setPurposeDirty}
              onPurposeDraftChange={(value) => updateManagedDocDraft({ purpose: value })}
              purposeEditorRef={purposeEditorRef}
            />
            {!isCreate && (
              <React.Suspense fallback={<WorkspaceTabLoadingFallback label={t('portfolio:workspace.project.loadingTabs.activity')} />}>
                <ProjectActivityTab
                  entityId={form?.id || ''}
                  activities={form?.activities || []}
                  currentStatus={form?.status || ''}
                  allowedTransitions={ALLOWED_TRANSITIONS[form?.status] || []}
                  statusOptions={statusOptions}
                  onAddComment={handleAddComment}
                  onUpdateComment={handleUpdateComment}
                  currentUserId={profile?.id}
                  readOnly={!canManage}
                  onImageUpload={handleImageUpload}
                  onImageUrlImport={handleImageUrlImport}
                />
              </React.Suspense>
            )}
          </Stack>
        )}

        {routeTab === 'scoring' && !isCreate && (
          <React.Suspense fallback={<WorkspaceTabLoadingFallback label={t('portfolio:workspace.project.loadingTabs.scoring')} />}>
            <ProjectScoringTab
              form={form}
              mandatoryBypassEnabled={portfolioSettings?.mandatory_bypass_enabled ?? false}
              onDirtyChange={setScoringDirty}
              onScoreChange={(newScore) => setForm((prev: any) => ({ ...prev, priority_score: newScore }))}
              readOnly={!canManage}
              scoringEditorRef={scoringEditorRef}
            />
          </React.Suspense>
        )}

        {routeTab === 'timeline' && !isCreate && (
          <React.Suspense fallback={<WorkspaceTabLoadingFallback label={t('portfolio:workspace.project.loadingTabs.timeline')} />}>
            <ProjectTimelineTab
              canManage={canManage}
              form={form}
              projectId={loadedProjectId || id}
              onError={setSaveError}
              onNavigateToTask={navigateWithTaskWorkspaceContext}
              onRefetch={refetch}
              onSetForm={setForm}
              onUpdate={(patch) => { void persistPanelPatch(patch); }}
            />
          </React.Suspense>
        )}

        {routeTab === 'effort' && !isCreate && (
          <React.Suspense fallback={<WorkspaceTabLoadingFallback label={t('portfolio:workspace.project.loadingTabs.progress')} />}>
            <ProjectEffortTab
              businessAllocationData={businessAllocationData}
              canContributeToProject={canContributeToProject}
              canManage={canManage}
              canProjectAdmin={canProjectAdmin}
              form={form}
              itAllocationData={itAllocationData}
              onError={setSaveError}
              onRefetch={refetch}
              onRefetchBusinessAlloc={refetchBusinessAlloc}
              onRefetchItAlloc={refetchItAlloc}
              onUpdate={(patch) => { void persistPanelPatch(patch); }}
              profileId={profile?.id}
              projectId={loadedProjectId || id}
              taskTimeEntries={taskTimeEntries}
              taskTimeSummary={taskTimeSummary}
            />
          </React.Suspense>
        )}

        {routeTab === 'costs' && !isCreate && loadedProjectId && (
          <React.Suspense fallback={<WorkspaceTabLoadingFallback label={t('portfolio:labels.costs')} />}>
            <CostsTab kind="projects" id={loadedProjectId} status={form?.status} />
          </React.Suspense>
        )}

        {routeTab === 'tasks' && !isCreate && (
          <React.Suspense fallback={<WorkspaceTabLoadingFallback label={t('portfolio:workspace.project.loadingTabs.tasks')} />}>
            <ProjectTasksPanel
              projectId={form?.id || id}
              projectAddress={projectMatchesCurrentRoute && data?.item_number ? formatItemRef('project', data.item_number) : null}
              phases={form?.phases || []}
              disabled={!canContributeToProject}
              onTasksChange={() => {
                void projectTasksCountQuery.refetch();
              }}
            />
          </React.Suspense>
        )}

        {routeTab === 'relations' && !isCreate && form?.id && (
          <React.Suspense fallback={<WorkspaceTabLoadingFallback label={t('portfolio:workspace.project.loadingTabs.relations')} />}>
            <Stack spacing={3}>
              <Stack spacing={1.25}>
                <RelationsSectionTitle>{t('portfolio:workspace.project.sections.dependencies')}</RelationsSectionTitle>
                <DependencySelector
                  entityType="project"
                  entityId={form.id}
                  dependencies={form?.dependencies || []}
                  onAdd={handleAddDependency}
                  onRemove={handleRemoveDependency}
                  disabled={!canManage}
                />
              </Stack>
              <PortfolioRelationsTab
                entity="project"
                id={form.id}
                onRelationsChange={() => {
                  void queryClient.invalidateQueries({ queryKey: portfolioLinksKey('project', form.id) });
                }}
              />
            </Stack>
          </React.Suspense>
        )}

        {routeTab === 'knowledge' && !isCreate && form?.id && (
          <React.Suspense fallback={<WorkspaceTabLoadingFallback label={t('portfolio:workspace.project.loadingTabs.knowledge')} />}>
            <ProjectKnowledgeTab
              entityId={form.id}
              canCreate={hasLevel('knowledge', 'member')}
            />
          </React.Suspense>
        )}

        {routeTab === RECORD_HISTORY_TAB_KEY && !isCreate && form?.id && (
          <WorkspaceTabBoundary resetKey={routeTab} onRetry={historyTab.retry}>
            <React.Suspense fallback={null}>
              <HistoryTab key={form.id} table="portfolio_projects" recordId={form.id} />
            </React.Suspense>
          </WorkspaceTabBoundary>
        )}

      </PortfolioDetailWorkspaceShell>

      <StatusChangeDialog
        open={statusDialogOpen}
        currentStatus={form?.status || ''}
        newStatus={pendingStatus || ''}
        onConfirm={handleStatusDialogConfirm}
        onCancel={handleStatusDialogCancel}
      />

    </Box>
  );
}
