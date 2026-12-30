import TextTooltip from '../../components/workspace/TextTooltip';
import React from 'react';
import { Alert, Box, IconButton, LinearProgress, Stack, Typography, useTheme } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { useKanapDialogs } from '../../components/design';
import { useFeatures } from '../../config/FeaturesContext';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';
import { useRecordTab } from '../../hooks/useRecordTab';
import { useTechnologyItemNav } from '../../hooks/useModuleItemNav';
import { useLocale } from '../../i18n/useLocale';
import { getApiErrorMessage, isDuplicateError } from '../../utils/apiErrorMessage';
import { catalogOptionLabel, offeredCatalogOptions } from '../../utils/catalogOffered';
import { deleteFailureReason, refusalCounts } from '../../utils/deleteRefusal';
import type { DeleteCheck } from '../../components/DeleteSelectedButton';
import { movedSoftware, softwarePath } from '../../utils/softwareKind';
import { getDotColor, LIFECYCLE_COLORS } from '../../utils/statusColors';
import PortfolioDetailWorkspaceShell from '../portfolio/workspace/PortfolioDetailWorkspaceShell';
import { PortfolioMetadataItem, PortfolioStatusMetadata } from '../portfolio/workspace/PortfolioMetadataBar';
import TechnologyOverviewTab, {
  TechnologyProperties,
  type TechnologyDetail,
  type TechnologyPatch,
} from './workspace/TechnologyOverviewTab';
import TechnologyServersTab, { countServers, technologyServersKey, type TechnologyServerRow } from './workspace/TechnologyServersTab';
import TechnologyApplicationsTab, { countApplications, technologyApplicationsKey, type TechnologyApplicationsData } from './workspace/TechnologyApplicationsTab';
import SoftwareIdentifiers from './workspace/SoftwareIdentifiers';
import TechnologyCatalogSuggestion from './workspace/TechnologyCatalogSuggestion';
import TechnologyComplianceTab from './workspace/TechnologyComplianceTab';
import TechnologyOperationsTab from './workspace/TechnologyOperationsTab';
import TechnologyRelationsTab, { fetchTechnologyRelations, technologyRelationsCount, technologyRelationsKey } from './workspace/TechnologyRelationsTab';
import TechnologyVulnerabilitiesSection, { readAgainAfter, useTechnologyVulnerabilities } from './workspace/TechnologyVulnerabilitiesSection';
import SecurityTrackerNote from './workspace/SecurityTrackerNote';
import ChangeTypeButton from '../../components/software/ChangeTypeButton';
import DeleteIconButton from '../../components/workspace/DeleteIconButton';
import RecordNotFound, { isNotFound } from '../../components/workspace/RecordNotFound';
import { WorkspaceTabBoundary, retryableLazy } from '../../components/workspace/WorkspaceTabBoundary';
import { RECORD_HISTORY_TAB_KEY } from '../../components/history/recordHistoryTabKey';
import { useRecentlyViewed } from '../workspace/hooks/useRecentlyViewed';
import { useRecordSaveStatus } from '../../hooks/useRecordSaveStatus';

type TabKey = 'overview' | 'servers' | 'applications' | 'operations' | 'vulnerabilities' | 'compliance' | 'relations' | typeof RECORD_HISTORY_TAB_KEY;
const historyTab = retryableLazy(() => import('../../components/history/RecordHistoryTab'));
const HistoryTab = historyTab.Component;
const TAB_KEYS: TabKey[] = ['overview', 'servers', 'applications', 'operations', 'vulnerabilities', 'compliance', 'relations', RECORD_HISTORY_TAB_KEY];

function TechnologyDeleteButton({ technology, onDeleted, onError }: {
  technology: TechnologyDetail;
  onDeleted: () => void;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const dialogs = useKanapDialogs();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [deleting, setDeleting] = React.useState(false);
  const handleClick = async () => {
    const check = await api.post<{ refused?: DeleteCheck['refused']; removes: Array<{ type: string; total: number }> }>('/technologies/delete-check', { ids: [technology.id] })
      .then((res) => res.data)
      .catch((err) => {
        // Without the count of what goes with it, the delete is not offered.
        onError(getApiErrorMessage(err, t, t('workspace.technology.messages.deleteCheckFailed')));
        return null;
      });
    if (!check) return;
    // Refused (lines outside the person's data access): the reason, Close only.
    const refusal = check.refused?.find((item) => item.id === technology.id);
    if (refusal) {
      await dialogs.alert({ title: t('common:delete.recordTitle', { name: technology.name }), message: deleteFailureReason(refusal, t, locale) });
      return;
    }
    const removes = check.removes || [];
    const confirmed = await dialogs.confirm({
      title: t('common:delete.recordTitle', { name: technology.name }),
      message: removes.length
        ? t('workspace.technology.deleteMessageWithUsages', { name: technology.name, usages: refusalCounts({ usages: removes }, t, locale) })
        : t('workspace.technology.deleteMessage', { name: technology.name }),
      confirmLabel: removes.length ? t('workspace.technology.deleteAnyway') : t('common:buttons.delete'),
      intent: 'danger',
    });
    if (!confirmed) return;
    setDeleting(true);
    try {
      await api.delete(`/technologies/${technology.id}`);
      await queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0]).startsWith('technolog') });
      onDeleted();
    } catch (err) {
      setDeleting(false);
      onError(getApiErrorMessage(err, t, t('workspace.technology.messages.deleteFailed')));
    }
  };
  return (
    <DeleteIconButton onClick={() => { void handleClick(); }} disabled={deleting} />
  );
}

export default function TechnologyWorkspacePage() {
  const { t } = useTranslation(['it', 'common']);
  const theme = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const { params, rememberTab } = useRecordTab('technology');
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasLevel } = useAuth();
  const { byField, labelFor } = useItOpsEnumOptions();
  const [error, setError] = React.useState<string | null>(null);
  const routeId = String(params.id || '');
  const { status: saveStatus, track } = useRecordSaveStatus(routeId);

  const vulnerabilityFeed = useFeatures().config.features.vulnerabilityFeed === true;
  const tabKeys = TAB_KEYS.filter((key) => key !== 'vulnerabilities' || vulnerabilityFeed);
  const routeTab: TabKey = tabKeys.includes(params.tab as TabKey) ? params.tab as TabKey : 'overview';
  const canManage = hasLevel('infrastructure', 'member');
  const canDelete = hasLevel('infrastructure', 'admin');
  const queryKey = React.useMemo(() => ['technology-workspace', routeId], [routeId]);

  const technologyQuery = useQuery({
    queryKey,
    queryFn: async () => (await api.get<TechnologyDetail>(`/technologies/${routeId}`)).data,
    enabled: !!routeId,
    placeholderData: (previous) => previous,
  });
  const technology = technologyQuery.data || null;
  // The software changed kind since this address was kept: its page is elsewhere.
  const moved = movedSoftware(technologyQuery.error);
  const movedTo = moved ? softwarePath(moved.kind, moved.reference) : null;
  React.useEffect(() => {
    if (movedTo) navigate(movedTo, { replace: true });
  }, [movedTo, navigate]);
  // The technology the address names, not the previous one kept on screen while the next one loads.
  const technologyMatchesRoute = !!technology && !technologyQuery.isPlaceholderData
    && (technology.id === routeId.toLowerCase() || technology.reference?.toUpperCase() === routeId.toUpperCase());

  // An address by uuid (or `tec-3`) becomes the technology's reference through the router, tab, query
  // and hash kept: the read is put under the reference's entry first, so the page shows it at once.
  // Back and reload then show the reference.
  React.useEffect(() => {
    if (!technology || !technologyMatchesRoute || !technology.reference || routeId === technology.reference) return;
    queryClient.setQueryData(['technology-workspace', technology.reference], technology);
    navigate(`/it/technologies/${technology.reference}${params.tab ? `/${params.tab}` : ''}${location.search}${location.hash}`, { replace: true });
  }, [location.hash, location.search, navigate, params.tab, queryClient, routeId, technology, technologyMatchesRoute]);
  const { addToRecent } = useRecentlyViewed();
  React.useEffect(() => {
    if (technologyMatchesRoute && technology?.id && technology.name) addToRecent('technology', technology.id, technology.name, technology.reference || undefined);
  }, [addToRecent, technology?.id, technology?.name, technology?.reference, technologyMatchesRoute]);
  // One read per tab: the badges and the tabs share these queries.
  const technologyId = technology?.id ?? '';
  const serversQuery = useQuery({
    queryKey: technologyServersKey(technologyId),
    queryFn: async () => (await api.get<{ items: TechnologyServerRow[] }>(`/technologies/${technologyId}/assets`)).data,
    enabled: !!technologyId,
  });
  const applicationsQuery = useQuery({
    queryKey: technologyApplicationsKey(technologyId),
    queryFn: async () => (await api.get<TechnologyApplicationsData>(`/technologies/${technologyId}/applications`)).data,
    enabled: !!technologyId,
  });
  // The Relations badge counts the rows of the sections the caller sees; the tab reads the same cache.
  const relationsQuery = useQuery({
    queryKey: technologyRelationsKey(technologyId),
    queryFn: () => fetchTechnologyRelations(technologyId),
    enabled: !!technologyId,
  });
  const vulnerabilities = useTechnologyVulnerabilities(technologyId, vulnerabilityFeed).data;
  const badges: Partial<Record<TabKey, number>> = {
    vulnerabilities: vulnerabilities?.to_review || undefined,
    servers: serversQuery.data ? countServers(serversQuery.data.items) : undefined,
    applications: applicationsQuery.data?.items ? countApplications(applicationsQuery.data.items) : undefined,
    relations: technologyRelationsCount(relationsQuery.data),
  };

  const listSearch = searchParams.toString();
  // Previous / next through the list, with its sort, search and filters, on the current tab.
  const nav = useTechnologyItemNav({
    id: technologyId,
    sort: searchParams.get('sort'),
    q: searchParams.get('q'),
    filters: searchParams.get('filters'),
    enabled: !!technologyId,
  });
  const openNeighbour = (reference: string | null) => {
    if (reference) navigate(`/it/technologies/${reference}/${routeTab}${listSearch ? `?${listSearch}` : ''}`);
  };
  const closeWorkspace = React.useCallback(() => {
    navigate(`/it/technologies${listSearch ? `?${listSearch}` : ''}`);
  }, [listSearch, navigate]);

  const setCache = React.useCallback((updater: (prev: TechnologyDetail) => TechnologyDetail) => {
    queryClient.setQueryData<TechnologyDetail>(queryKey, (prev) => (prev ? updater(prev) : prev));
  }, [queryClient, queryKey]);

  // Edits are saved one after the other, each on the latest record.
  const saveQueue = React.useRef<Promise<void>>(Promise.resolve());
  const patchTechnology = React.useCallback((patch: TechnologyPatch): Promise<void> => {
    const id = technology?.id;
    if (!id) return Promise.resolve();
    setCache((prev) => ({ ...prev, ...patch }));
    const run = saveQueue.current.then(async () => {
      setError(null);
      try {
        const res = await api.patch<TechnologyDetail>(`/technologies/${id}`, patch);
        setCache((prev) => ({ ...prev, ...res.data }));
        await queryClient.invalidateQueries({ predicate: ({ queryKey: [head] }) => head === 'technologies' || head === 'grid-filter-values' || readAgainAfter(patch, head) });
      } catch (err) {
        setError(isDuplicateError(err)
          ? t('workspace.technology.messages.duplicateName')
          : getApiErrorMessage(err, t, t('workspace.technology.messages.saveFailed')));
        await technologyQuery.refetch();
        throw err;
      }
    });
    // A caller that ignores the promise still leaves the rejection handled. The next edit waits for this one.
    saveQueue.current = run.then(() => undefined, () => undefined);
    return track(run);
  }, [queryClient, setCache, t, technology?.id, technologyQuery, track]);

  // Rule P7: the lifecycles still offered, plus the one the technology holds.
  const heldLifecycle = technology?.lifecycle;
  const lifecycleOptions = React.useMemo(() => offeredCatalogOptions(byField.lifecycleStatus, heldLifecycle).map((option) => ({
    value: option.code,
    label: catalogOptionLabel(option, t),
    color: getDotColor(LIFECYCLE_COLORS[option.code] || 'default', theme.palette.mode),
  })), [byField.lifecycleStatus, heldLifecycle, theme.palette.mode, t]);

  if (!hasLevel('infrastructure', 'reader')) {
    return <Box sx={{ p: 2 }}><Alert severity="error">{t('workspace.technology.notFound')}</Alert></Box>;
  }

  if ((technologyQuery.isLoading && !technology) || movedTo) {
    return (
      <Box sx={{ p: 2 }}>
        <LinearProgress sx={{ mb: 2 }} />
        <Typography variant="body2" color="text.secondary">{t('workspace.technology.loading')}</Typography>
      </Box>
    );
  }

  if (technologyQuery.error || !technology) {
    return (
      <RecordNotFound
        message={!technologyQuery.error || isNotFound(technologyQuery.error) ? t('workspace.technology.notFound') : t('common:messages.loadFailed')}
        listPath={`/it/technologies${listSearch ? `?${listSearch}` : ''}`}
      />
    );
  }

  const tabs = tabKeys.map((key) => ({
    key,
    label: t(`workspace.technology.tabs.${key}`),
    badge: badges[key],
  }));

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <PortfolioDetailWorkspaceShell
        notices={error ? <Alert severity="error">{error}</Alert> : undefined}
        saveStatus={saveStatus}
        activeTab={routeTab}
        tabs={tabs}
        onTabChange={(next) => navigate(`/it/technologies/${technology.reference}/${next}${listSearch ? `?${listSearch}` : ''}`)}
        onTabClick={rememberTab}
        drawerStorageKey="kanap.technologies.drawerOpen"
        backLabel={t('pages.technologies.title')}
        onBack={closeWorkspace}
        itemReference={technology.reference}
        onCopyReference={() => { void navigator.clipboard?.writeText(technology.reference); }}
        nav={nav.total > 0 ? {
          currentIndex: nav.index + 1,
          totalCount: nav.total,
          hasPrev: nav.hasPrev,
          hasNext: nav.hasNext,
          onPrev: () => openNeighbour(nav.prevId),
          onNext: () => openNeighbour(nav.nextId),
          previousLabel: t('workspace.technology.previous'),
          nextLabel: t('workspace.technology.next'),
        } : undefined}
        title={technology.name}
        titleFallback={t('workspace.technology.untitled')}
        canEditTitle={canManage}
        onTitleSave={(value) => { if (value.trim()) patchTechnology({ name: value.trim() }); }}
        metadata={(
          <>
            <PortfolioStatusMetadata
              value={technology.lifecycle || 'active'}
              label={labelFor('lifecycleStatus', technology.lifecycle) || t('common:selects.notSet')}
              color={getDotColor(LIFECYCLE_COLORS[technology.lifecycle] || 'default', theme.palette.mode)}
              options={lifecycleOptions}
              onChange={(value) => patchTechnology({ lifecycle: value })}
              disabled={!canManage}
            />
            <PortfolioMetadataItem label={t('workspace.technology.fields.family')}>
              {labelFor('technologyFamily', technology.family) || t('common:selects.notSet')}
            </PortfolioMetadataItem>
          </>
        )}
        actions={(
          <>
            {technologyMatchesRoute && (
              <ChangeTypeButton
                items={[{ kind: 'technology', id: technology.id, reference: technology.reference, name: technology.name }]}
                onChanged={({ changed: [record] }) => navigate(softwarePath(record.kind, record.reference ?? record.id), { replace: true })}
              />
            )}
            {canDelete && <TechnologyDeleteButton technology={technology} onDeleted={closeWorkspace} onError={setError} />}
            <TextTooltip asChild title={t('common:buttons.close')}>
              <IconButton aria-label={t('common:buttons.close')} onClick={closeWorkspace} size="small">
                <CloseIcon />
              </IconButton>
            </TextTooltip>
          </>
        )}
        properties={(
          <TechnologyProperties
            technology={technology}
            canManage={canManage}
            onPatch={patchTechnology}
            onOwnersChange={(owners) => setCache((prev) => ({ ...prev, owners }))}
            onError={setError}
          />
        )}
      >
        {routeTab === 'overview' && (
          <TechnologyOverviewTab
            technology={technology}
            canManage={canManage}
            onPatch={patchTechnology}
            onVersionsChanged={async () => { await technologyQuery.refetch(); }}
            onError={setError}
          />
        )}
        {routeTab === 'servers' && (
          <TechnologyServersTab technologyId={technology.id} versions={technology.versions} canManage={canManage} />
        )}
        {routeTab === 'applications' && (
          <TechnologyApplicationsTab
            technologyId={technology.id}
            technologyReference={technology.reference}
            versions={technology.versions}
            canManage={canManage}
          />
        )}
        {routeTab === 'operations' && (
          <TechnologyOperationsTab technology={technology} canManage={canManage} onPatch={patchTechnology} onError={setError} />
        )}
        {routeTab === 'vulnerabilities' && (
          <Stack spacing={3.5}>
            {technology.catalog_security_tracker && <SecurityTrackerNote url={technology.catalog_security_tracker} editor={technology.editor} />}
            <TechnologyCatalogSuggestion technology={technology} canManage={canManage} onAttached={async () => { await technologyQuery.refetch(); }} onError={setError} />
            <TechnologyVulnerabilitiesSection technologyId={technology.id} canEdit={canManage} />
            <SoftwareIdentifiers software={technology} canManage={canManage} onChange={patchTechnology} />
          </Stack>
        )}
        {routeTab === 'compliance' && <TechnologyComplianceTab technology={technology} canManage={canManage} onPatch={patchTechnology} />}
        {routeTab === 'relations' && <TechnologyRelationsTab id={technology.id} />}
        {routeTab === RECORD_HISTORY_TAB_KEY && (
          <WorkspaceTabBoundary resetKey={routeTab} onRetry={historyTab.retry}>
            <React.Suspense fallback={null}>
              <HistoryTab key={technology.id} table="technologies" recordId={technology.id} />
            </React.Suspense>
          </WorkspaceTabBoundary>
        )}
      </PortfolioDetailWorkspaceShell>
    </Box>
  );
}
