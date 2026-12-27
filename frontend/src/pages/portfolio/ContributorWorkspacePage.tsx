import CloseRecordButton from '../../components/workspace/CloseRecordButton';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Menu, MenuItem, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import ChartCard from '../../components/reports/ChartCard';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { useLocale } from '../../i18n/useLocale';
import { daysPerWeekFromMonth, formatFigure } from './figures';
import useAutosave, { autosaveErrorMessage, type AutosaveStatus } from '../../hooks/useAutosave';
import { useRecordTab } from '../../hooks/useRecordTab';
import { sendPatchBuffer, usePatchBuffer } from '../../hooks/patchBuffer';
import { MONO_FONT_FAMILY } from '../../config/ThemeContext';
import { drawerMenuItemSx, longFormSurfaceFieldSx } from '../../theme/formSx';
import { useKanapDialogs } from '../../components/design';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import RecordNotFound, { isNotFound } from '../../components/workspace/RecordNotFound';
import { taskDetailTypography } from '../tasks/theme/taskDetailTokens';
import PortfolioDetailWorkspaceShell, {
  type PortfolioDetailWorkspaceTab,
} from './workspace/PortfolioDetailWorkspaceShell';
import { PortfolioMetadataItem } from './workspace/PortfolioMetadataBar';
import ContributorTimeLog from './components/ContributorTimeLog';
import ContributorSkillsTab, { availableSkillOptions, type SkillOption, type SkillProficiency } from './components/ContributorSkillsTab';
import AddSkillDialog from './components/AddSkillDialog';
import ContributorPropertiesDrawer, {
  type ContributorDrawerOption,
  type ContributorDrawerStream,
  type ContributorDrawerTeam,
  type ContributorDrawerValues,
} from './components/ContributorPropertiesDrawer';
import { orderContributors } from './contributorsOrdering';
import ContributorDailyCostRow from './components/ContributorDailyCostRow';
import { buildItemPath, formatItemRef } from '../../utils/item-ref';
import DeleteIconButton from '../../components/workspace/DeleteIconButton';
import RoadmapLinkButton from './components/roadmap-board/RoadmapLinkButton';
import { WorkspaceTabBoundary, retryableLazy } from '../../components/workspace/WorkspaceTabBoundary';
import { RECORD_HISTORY_TAB_KEY } from '../../components/history/recordHistoryTabKey';
import { hasAnyPortfolioReader } from './portfolioReaderAccess';
import { canReadCompanyLookup } from '../../components/fields/companyLookupAccess';

interface ContributorConfig {
  id: string | null;
  item_number: number | null;
  user_id: string;
  user_display_name: string;
  user_email: string;
  /** Columns of `users`, joined by the API; not contributor attributes. */
  job_title: string | null;
  external_auth_provider: string | null;
  areas_of_expertise: string[];
  skills: SkillProficiency[];
  project_availability: number;
  notes: string | null;
  team_id: string | null;
  team_name?: string | null;
  manager_user_id: string | null;
  manager_source: string | null;
  manager_name?: string | null;
  employment_type_id: string | null;
  employment_type_name?: string | null;
  default_source_id: string | null;
  default_category_id: string | null;
  default_stream_id: string | null;
  default_company_id: string | null;
}

/** Fields the workspace can PATCH; the contributor cache is the source of truth for all of them. */
type ContributorPatch = Partial<Pick<ContributorConfig,
  'skills' | 'project_availability' | 'notes' | 'team_id' | 'manager_user_id' | 'employment_type_id'
  | 'job_title'
  | 'default_source_id' | 'default_category_id' | 'default_stream_id' | 'default_company_id'
>>;

interface TimeStats {
  userId: string;
  averageProjectDays: number;
  monthly: Array<{ yearMonth: string; projectDays: number; otherDays: number; totalDays: number }>;
}

type ContributorTabKey = 'general' | 'skills' | 'time-logged' | typeof RECORD_HISTORY_TAB_KEY;
const LEGACY_DEFAULTS_TAB = 'defaults';

const isContributorTab = (value: string | undefined): value is ContributorTabKey =>
  value === 'general' || value === 'skills' || value === 'time-logged' || value === RECORD_HISTORY_TAB_KEY;

const historyTab = retryableLazy(() => import('../../components/history/RecordHistoryTab'));
const HistoryTab = historyTab.Component;

const DEFAULT_AVAILABILITY = 5;

/** The numeric column arrives as a string; a stored 0 is a valid value and must survive. */
function normalizeAvailability(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : DEFAULT_AVAILABILITY;
}

function normalizeConfig(raw: any): ContributorConfig {
  return {
    id: raw?.id ?? null,
    item_number: typeof raw?.item_number === 'number' ? raw.item_number : (raw?.item_number ? Number(raw.item_number) : null),
    user_id: raw?.user_id ?? '',
    user_display_name: raw?.user_display_name ?? '',
    user_email: raw?.user_email ?? '',
    job_title: raw?.job_title ?? null,
    external_auth_provider: raw?.external_auth_provider ?? null,
    areas_of_expertise: raw?.areas_of_expertise ?? [],
    skills: raw?.skills ?? [],
    project_availability: normalizeAvailability(raw?.project_availability),
    notes: raw?.notes ?? null,
    team_id: raw?.team_id ?? null,
    team_name: raw?.team_name ?? null,
    manager_user_id: raw?.manager_user_id ?? null,
    manager_source: raw?.manager_source ?? null,
    manager_name: raw?.manager_name ?? null,
    employment_type_id: raw?.employment_type_id ?? null,
    employment_type_name: raw?.employment_type_name ?? null,
    default_source_id: raw?.default_source_id ?? null,
    default_category_id: raw?.default_category_id ?? null,
    default_stream_id: raw?.default_stream_id ?? null,
    default_company_id: raw?.default_company_id ?? null,
  };
}

/**
 * Notes keep a local draft: the field must not be driven straight by the
 * query cache, whose observer notifications are batched asynchronously — a
 * controlled textarea would snap back to a stale value between keystrokes and
 * drop characters. The draft follows the cache only while the field is not
 * focused (initial load, rollback after a failed save, prev/next).
 */
function ContributorNotesField({
  value,
  onChange,
  readOnly,
  placeholder,
}: {
  value: string;
  onChange: (next: string) => void;
  readOnly: boolean;
  placeholder: string;
}) {
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    if (document.activeElement !== inputRef.current) setDraft(value);
  }, [value]);
  return (
    <TextField
      value={draft}
      onChange={(e) => { setDraft(e.target.value); onChange(e.target.value); }}
      inputRef={inputRef}
      multiline
      minRows={4}
      maxRows={12}
      fullWidth
      variant="standard"
      InputProps={{ readOnly }}
      placeholder={placeholder}
      sx={longFormSurfaceFieldSx}
    />
  );
}

const formatMonth = (yearMonth: string, locale: string) => {
  const date = new Date(`${yearMonth}T00:00:00Z`);
  return date.toLocaleString(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
};

/** Where a buffered edit goes, and the cache entry it updates. */
type SaveTarget = { endpoint: string; queryKey: readonly unknown[]; isSelf: boolean; userId: string | null };

export default function ContributorWorkspacePage() {
  const { t } = useTranslation(['portfolio', 'common', 'nav', 'errors']);
  const dialogs = useKanapDialogs();
  const locale = useLocale();
  const { params: { id: idParam, tab }, rememberTab } = useRecordTab('contributor');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasLevel, profile, refreshMe, tenantAuth } = useAuth();

  // Both `/contributors/me` and `/contributors/:id` render this page; on the
  // self route there is no `:id` param.
  // `:id` is the MEM-N business reference (or a legacy row UUID or CTR-N reference, the one of a
  // contributor before MEM-N; the API accepts all and the page rewrites the URL to the reference
  // once loaded).
  const isSelfRoute = !idParam;
  const contributorId = idParam;
  const contributorRouteId = contributorId || 'me';
  const basePath = `/portfolio/contributors/${contributorRouteId}`;
  const endpoint = isSelfRoute ? '/portfolio/team-members/me' : `/portfolio/team-members/${contributorId}`;

  const anyPortfolioReader = hasAnyPortfolioReader(hasLevel);
  const canEdit = isSelfRoute ? anyPortfolioReader : hasLevel('portfolio_settings', 'member');
  const canDelete = !isSelfRoute && hasLevel('portfolio_settings', 'admin');
  const canManageTeams = !isSelfRoute && hasLevel('portfolio_settings', 'member');
  const canViewTime = hasLevel('portfolio_settings', 'reader');
  const canListContributors = !isSelfRoute && hasLevel('portfolio_settings', 'reader');
  const canReadCompanies = canReadCompanyLookup(hasLevel);
  const canReadRates = !isSelfRoute && hasLevel('portfolio_costs', 'contributor');

  // The self route renders before any contributor row exists. The signed-in
  // profile is the authority on one's own `users` columns, so the placeholder
  // carries them: otherwise an Entra user without a contributor row would see
  // the job title as editable and be refused by the server on the first save.
  const selfPlaceholder = useCallback(() => normalizeConfig({
    user_id: profile?.id,
    job_title: profile?.job_title,
    external_auth_provider: profile?.external_auth_provider,
  }), [profile?.external_auth_provider, profile?.id, profile?.job_title]);

  const [error, setError] = useState<string | null>(null);
  const [teamAnchor, setTeamAnchor] = useState<HTMLElement | null>(null);
  // `manager_name` is a joined column: the optimistic cache keeps the id the
  // picker just wrote but not the name behind it, and refetching mid-edit would
  // clobber a half-typed note. The picked name covers the gap until the next read.
  const [pickedManager, setPickedManager] = useState<{ id: string; name: string } | null>(null);
  const [addSkillOpen, setAddSkillOpen] = useState(false);

  // Legacy deep links (`/…/defaults`, Settings → Profile) land on General with
  // the properties drawer open, where the defaults now live.
  const legacyDefaultsLink = tab === LEGACY_DEFAULTS_TAB;
  const initialDrawerOpenRef = useRef<boolean | undefined>(legacyDefaultsLink ? true : undefined);
  useEffect(() => {
    if (legacyDefaultsLink) navigate(`${basePath}/general`, { replace: true });
  }, [basePath, legacyDefaultsLink, navigate]);

  // ---- Data -----------------------------------------------------------------

  const queryKey = useMemo(() => ['portfolio-contributor', contributorRouteId] as const, [contributorRouteId]);
  const { data: member, isLoading, error: loadError } = useQuery({
    queryKey,
    queryFn: async () => {
      try {
        const res = await api.get(endpoint);
        return res.data ? normalizeConfig(res.data) : null;
      } catch (e: any) {
        if (isSelfRoute && e?.response?.status === 404) return null;
        throw e;
      }
    },
    enabled: isSelfRoute ? anyPortfolioReader : !!contributorId,
  });

  // The History tab once the contributor is stored: one's own page opens before its first save. While
  // the contributor loads it is there too, so a page opened on it does not show General first.
  const hasRecord = !!member?.id;
  const tabs = useMemo<PortfolioDetailWorkspaceTab[]>(() => [
    { key: 'general', label: t('portfolio:workspace.contributor.tabs.general') },
    { key: 'skills', label: t('portfolio:workspace.contributor.tabs.skills') },
    ...(canViewTime ? [{ key: 'time-logged', label: t('portfolio:workspace.contributor.tabs.timeLogged') }] : []),
    ...(hasRecord || isLoading ? [{ key: RECORD_HISTORY_TAB_KEY, label: t('portfolio:labels.history') }] : []),
  ], [canViewTime, hasRecord, isLoading, t]);
  const activeTab: ContributorTabKey = (
    isContributorTab(tab) && tabs.some((tabDef) => tabDef.key === tab)
  ) ? tab : 'general';

  const reference = member?.item_number ? formatItemRef('contributor', member.item_number) : null;
  const referencePath = reference ? buildItemPath('contributor', reference) : null;
  // Legacy UUID and CTR-N links: swap the URL for the current reference, keeping the
  // loaded record under the new cache key so nothing refetches or flickers.
  useEffect(() => {
    if (isSelfRoute || !member || !reference || !referencePath || contributorId === reference) return;
    queryClient.setQueryData(['portfolio-contributor', reference], member);
    navigate(`${referencePath}/${isContributorTab(tab) ? tab : 'general'}`, { replace: true });
  }, [contributorId, isSelfRoute, member, navigate, queryClient, reference, referencePath, tab]);

  const { data: timeStats } = useQuery({
    queryKey: ['contributor-time-stats', member?.id],
    queryFn: async () => {
      const res = await api.get(`/portfolio/team-members/${member?.id}/time-stats`);
      return res.data as TimeStats;
    },
    enabled: canViewTime && !!member?.id,
  });

  // The API fills the rolling window with zeros even when there are no time entries.
  const hasMonthlyLoad = timeStats?.monthly.some((m) => m.projectDays || m.otherDays || m.totalDays);

  const { data: teams = [] } = useQuery({
    queryKey: ['portfolio-teams'],
    queryFn: async () => (await api.get('/portfolio/teams')).data as ContributorDrawerTeam[],
    enabled: canManageTeams || canListContributors,
  });

  const { data: employmentTypes = [] } = useQuery({
    queryKey: ['portfolio-employment-types'],
    queryFn: async () => (await api.get('/portfolio/employment-types')).data as ContributorDrawerOption[],
    enabled: canManageTeams || canListContributors,
  });

  const { data: contributorsList } = useQuery({
    queryKey: ['portfolio-contributors'],
    queryFn: async () => ((await api.get('/portfolio/team-members')).data?.items || []) as Array<{ id: string; item_number?: number; team_id?: string | null; user_id?: string }>,
    enabled: canListContributors,
  });

  const { data: skillsData } = useQuery({
    queryKey: ['portfolio-skills'],
    queryFn: async () => (await api.get('/portfolio/skills')).data as { items: SkillOption[] },
    enabled: isSelfRoute ? anyPortfolioReader : hasLevel('portfolio_settings', 'reader'),
  });

  const { data: classificationData } = useQuery({
    queryKey: ['portfolio-classification'],
    queryFn: async () => (await api.get('/portfolio/classification/all')).data as {
      sources: ContributorDrawerOption[];
      categories: ContributorDrawerOption[];
      streams: ContributorDrawerStream[];
    },
    // Read whenever a portfolio level opens it: the default values show read-only too.
    enabled: anyPortfolioReader,
  });

  // ---- Autosave -------------------------------------------------------------
  // The contributor query cache is the single source of truth: every edit is
  // written to it optimistically, buffered with the contributor it was typed
  // on (the page stays mounted from one contributor to the next, so a field
  // only ever goes to its own contributor), and flushed by one debounced
  // controller so PATCHes never overlap.

  const patchBuffer = usePatchBuffer<ContributorPatch>();
  const saveTargetsRef = useRef(new Map<string, SaveTarget>());
  const deletedRef = useRef(false);

  /** The contributor as stored, with the fields still typed and not saved shown over it. */
  const reloadTarget = useCallback(async (target: SaveTarget) => {
    await queryClient.invalidateQueries({ queryKey: target.queryKey });
    const held = patchBuffer.held(target.endpoint);
    if (held) queryClient.setQueryData<ContributorConfig | null>(target.queryKey, (previous) => (previous ? { ...previous, ...held } : previous));
  }, [patchBuffer, queryClient]);

  const handleAutosaveError = useCallback((e: unknown) => {
    // A busy save is still kept (the message says it is not saved yet); a refused one was
    // dropped and the contributor reloaded (onRefused below): the user re-applies the edit.
    setError(autosaveErrorMessage(e, t, t('portfolio:workspace.contributor.messages.saveFailed')));
  }, [t]);

  const { schedule: scheduleSave, flush: flushSave, status: autosaveStatus, isBusy: isSaveBusy, discard: discardSave } = useAutosave({
    onError: handleAutosaveError,
  });

  // The daily cost saves on its own route (a PUT/DELETE on the rates, outside the patch buffer);
  // its save state joins the autosave one in the shared indicator.
  const [rateSaveStatus, setRateSaveStatus] = useState<AutosaveStatus>('idle');

  const flushPending = useCallback(() => sendPatchBuffer(
    patchBuffer,
    async (endpoint, patch) => {
      const target = saveTargetsRef.current.get(endpoint);
      if (deletedRef.current || !target) return;
      const res = await api.patch(target.endpoint, patch);
      const savedId: string | undefined = res.data?.id;
      // The job title is a `users` column the signed-in profile carries too, so
      // a change to one's own must reach the header and Settings > Profile.
      if ('job_title' in patch && target.userId === profile?.id) {
        void refreshMe();
      }
      // Keep the optimistic values (an edit made during the request must win);
      // only the id and the MEM-n number are taken from the response, which
      // matters for the first self-service save that creates the config.
      if (savedId) {
        const savedNumber = normalizeConfig(res.data).item_number;
        queryClient.setQueryData<ContributorConfig | null>(target.queryKey, (previous) => (
          previous && !previous.id ? { ...previous, id: savedId, item_number: previous.item_number ?? savedNumber } : previous
        ));
      }
      if (!target.isSelf) {
        void queryClient.invalidateQueries({ queryKey: ['portfolio-contributors'] });
        void queryClient.invalidateQueries({ queryKey: ['portfolio-teams'] });
      }
      void queryClient.invalidateQueries({ queryKey: ['portfolio-contributor', 'me'], exact: true, refetchType: 'none' });
      if (profile?.id) {
        void queryClient.invalidateQueries({ queryKey: ['classification-defaults', profile.id] });
      }
    },
    {
      // Refused for good: the contributor's stored values come back on screen.
      onRefused: (endpoint) => {
        const target = saveTargetsRef.current.get(endpoint);
        if (target) void reloadTarget(target);
      },
    },
  ), [patchBuffer, profile?.id, queryClient, refreshMe, reloadTarget]);

  const patch = useCallback((partial: ContributorPatch) => {
    if (!canEdit) return;
    queryClient.setQueryData<ContributorConfig | null>(queryKey, (previous) => ({
      ...(previous ?? selfPlaceholder()),
      ...partial,
    }));
    saveTargetsRef.current.set(endpoint, {
      endpoint,
      queryKey,
      isSelf: isSelfRoute,
      userId: member?.user_id || profile?.id || null,
    });
    patchBuffer.add(endpoint, partial);
    scheduleSave(flushPending);
  }, [canEdit, endpoint, flushPending, isSelfRoute, member?.user_id, patchBuffer, profile?.id, queryClient, queryKey, scheduleSave, selfPlaceholder]);

  // An edit still pending for the previous contributor (prev/next, back button) goes to that contributor now.
  useEffect(() => {
    if (patchBuffer.holdsOtherThan(endpoint)) void flushSave();
  }, [endpoint, flushSave, patchBuffer]);

  /** Drops every edit not saved yet and shows the stored values again (the user chose to leave without them). */
  const discardUnsaved = useCallback(() => {
    const targets = patchBuffer.targets();
    discardSave();
    patchBuffer.discard();
    for (const key of targets) {
      const target = saveTargetsRef.current.get(key);
      if (target) void reloadTarget(target);
    }
  }, [discardSave, patchBuffer, reloadTarget]);

  // A save that still fails once flushed (the server stays busy) must not trap the user on
  // the contributor: leaving is offered, and drops what could not be saved.
  const flushOrLeave = useCallback(async (): Promise<boolean> => {
    if (await flushSave()) return true;
    // Refused and reloaded: nothing left to lose, the message says why.
    if (!isSaveBusy()) return false;
    const leave = await dialogs.confirm({
      title: t('common:autosave.leaveTitle'),
      message: t('common:autosave.leaveMessage'),
      confirmLabel: t('common:autosave.leaveConfirm'),
      intent: 'danger',
    });
    if (!leave) return false;
    discardUnsaved();
    setError(null);
    return true;
  }, [dialogs, discardUnsaved, flushSave, isSaveBusy, t]);

  // ---- Navigation (all controlled transitions drain the autosave first) -----

  const handleTabChange = useCallback(async (nextTab: string) => {
    if (nextTab === activeTab) return;
    if (!(await flushOrLeave())) return;
    navigate(`${basePath}/${nextTab}`);
  }, [activeTab, basePath, flushOrLeave, navigate]);

  const backPath = isSelfRoute ? '/settings/profile' : '/portfolio/contributors';
  const handleBack = useCallback(async () => {
    if (!(await flushOrLeave())) return;
    navigate(backPath);
  }, [backPath, flushOrLeave, navigate]);

  const orderedRefs = useMemo(() => (
    contributorsList
      ? orderContributors(contributorsList, teams, t('portfolio:contributors.filters.unassigned'))
        .filter((c) => c.item_number)
        .map((c) => formatItemRef('contributor', c.item_number as number))
      : []
  ), [contributorsList, t, teams]);
  const navIndex = reference ? orderedRefs.indexOf(reference) : -1;
  const goToContributor = useCallback(async (targetRef: string | undefined) => {
    if (!targetRef || !(await flushOrLeave())) return;
    navigate(`${buildItemPath('contributor', targetRef)}/${activeTab}`);
  }, [activeTab, flushOrLeave, navigate]);
  const nav = navIndex >= 0 ? {
    currentIndex: navIndex + 1,
    totalCount: orderedRefs.length,
    hasPrev: navIndex > 0,
    hasNext: navIndex < orderedRefs.length - 1,
    onPrev: () => { void goToContributor(orderedRefs[navIndex - 1]); },
    onNext: () => { void goToContributor(orderedRefs[navIndex + 1]); },
    previousLabel: t('portfolio:workspace.contributor.nav.previous'),
    nextLabel: t('portfolio:workspace.contributor.nav.next'),
  } : undefined;

  // ---- Delete ---------------------------------------------------------------

  const handleDelete = useCallback(async () => {
    if (!contributorId || isSelfRoute) return;
    if (!(await dialogs.confirm({
      message: t('portfolio:workspace.contributor.confirmations.remove'),
      confirmLabel: t('common:buttons.remove'),
      intent: 'danger',
    }))) return;
    // Nothing pending may reach the server after the row is gone.
    discardSave();
    patchBuffer.discard();
    await flushSave();
    try {
      await api.delete(`/portfolio/team-members/${contributorId}`);
      deletedRef.current = true;
      queryClient.removeQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: ['portfolio-contributors'] });
      navigate('/portfolio/contributors');
    } catch (e: any) {
      setError(getApiErrorMessage(e, t, t('portfolio:workspace.contributor.messages.deleteFailed')));
    }
  }, [contributorId, dialogs, discardSave, flushSave, isSelfRoute, navigate, patchBuffer, queryClient, queryKey, t]);

  // ---- Skills handlers ------------------------------------------------------

  const skills = member?.skills ?? [];
  const handleAddSkill = useCallback((skillId: string, level: number) => {
    if (skills.some((s) => s.skill_id === skillId)) return;
    patch({ skills: [...skills, { skill_id: skillId, proficiency: level }] });
  }, [patch, skills]);
  const addableSkills = useMemo(
    () => availableSkillOptions(skillsData?.items ?? [], skills),
    [skillsData?.items, skills],
  );
  const handleRemoveSkill = useCallback((skillId: string) => {
    patch({ skills: skills.filter((s) => s.skill_id !== skillId) });
  }, [patch, skills]);
  const handleLevelChange = useCallback((skillId: string, level: number) => {
    patch({ skills: skills.map((s) => (s.skill_id === skillId ? { ...s, proficiency: level } : s)) });
  }, [patch, skills]);

  // ---- Render ---------------------------------------------------------------

  const contributorTitle = (
    member?.user_display_name
    || (isSelfRoute && [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim())
    || member?.user_email
    || (isSelfRoute && profile?.email)
    || ''
  );
  // Another person's record that did not load: never one's own profile in its place.
  const unavailable = !isLoading && !member && !isSelfRoute;
  // A rate save must never hide a conflict or signal success while another change is pending.
  const saveStatus: AutosaveStatus = autosaveStatus === 'conflict' ? 'conflict'
    : autosaveStatus === 'error' || rateSaveStatus === 'error' ? 'error'
      : autosaveStatus === 'saving' || rateSaveStatus === 'saving' ? 'saving'
        : autosaveStatus === 'pending' ? 'pending'
          : rateSaveStatus === 'saved' ? 'saved' : autosaveStatus;
  const view = member ?? selfPlaceholder();
  const teamName = view.team_id
    ? (teams.find((team) => team.id === view.team_id)?.name || view.team_name || '')
    : '';

  const managerName = (
    pickedManager && pickedManager.id === view.manager_user_id
      ? pickedManager.name
      : (view.manager_name || '')
  );
  const managerContributor = view.manager_user_id
    ? contributorsList?.find((c) => c.user_id === view.manager_user_id)
    : undefined;
  const managerReference = managerContributor?.item_number
    ? formatItemRef('contributor', managerContributor.item_number)
    : null;

  // The job title lives on `users`, so a portfolio right does not grant it:
  // one's own profile is self-service, anyone else's needs `users:admin`
  // (fried, 2026-09-12). The server refuses the rest.
  const isOwnProfile = !!view.user_id && view.user_id === profile?.id;
  const canEditJobTitle = canEdit && (isOwnProfile || hasLevel('users', 'admin'));
  // Same three-part condition as the users grid: the directory rewrites
  // `job_title` at every sync, so a value typed here would not survive the
  // night. Read-only, exactly like an Entra manager.
  const jobTitleFromEntra = (
    tenantAuth?.sso_provider === 'entra'
    && !!tenantAuth?.sso_enabled
    && view.external_auth_provider === 'entra'
  );

  const drawerValues: ContributorDrawerValues = {
    job_title: view.job_title,
    team_id: view.team_id,
    manager_user_id: view.manager_user_id,
    manager_source: view.manager_source,
    employment_type_id: view.employment_type_id,
    project_availability: view.project_availability,
    default_source_id: view.default_source_id,
    default_category_id: view.default_category_id,
    default_stream_id: view.default_stream_id,
    default_company_id: view.default_company_id,
  };

  const metadata = (
    <>
      {!isSelfRoute && (
        <>
          <PortfolioMetadataItem
            label={t('portfolio:workspace.contributor.metadata.team')}
            onClick={canManageTeams ? (event) => setTeamAnchor(event.currentTarget) : undefined}
            title={canManageTeams ? t('portfolio:workspace.contributor.metadata.editTeam') : undefined}
          >
            {teamName || t('portfolio:workspace.contributor.metadata.noTeam')}
          </PortfolioMetadataItem>
          <Menu anchorEl={teamAnchor} open={!!teamAnchor} onClose={() => setTeamAnchor(null)}>
            {view.team_id && (
              <MenuItem
                onClick={() => { patch({ team_id: null }); setTeamAnchor(null); }}
                sx={drawerMenuItemSx}
              >
                — {t('common:buttons.clear')} —
              </MenuItem>
            )}
            {teams
              .filter((team) => team.is_active || team.id === view.team_id)
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((team) => (
                <MenuItem
                  key={team.id}
                  selected={team.id === view.team_id}
                  onClick={() => { patch({ team_id: team.id }); setTeamAnchor(null); }}
                  sx={drawerMenuItemSx}
                >
                  {team.name}
                </MenuItem>
              ))}
          </Menu>
          <PortfolioMetadataItem
            label={t('portfolio:workspace.contributor.metadata.manager')}
            onClick={managerReference ? () => navigate(buildItemPath('contributor', managerReference)) : undefined}
            title={managerReference ? t('portfolio:workspace.contributor.metadata.openManager') : undefined}
          >
            {managerName || t('portfolio:workspace.contributor.metadata.noManager')}
          </PortfolioMetadataItem>
        </>
      )}
      <PortfolioMetadataItem label={t('portfolio:workspace.contributor.metadata.availability')} mono>
        {t('portfolio:workspace.contributor.values.daysPerMonthShort', { count: formatFigure(view.project_availability, locale, 1) })}
        {' · '}
        {t('portfolio:workspace.contributor.values.daysPerWeekShort', { count: formatFigure(daysPerWeekFromMonth(view.project_availability), locale, 1) })}
      </PortfolioMetadataItem>
      <PortfolioMetadataItem>
        {t('portfolio:workspace.contributor.values.skillCount', { count: skills.length })}
      </PortfolioMetadataItem>
    </>
  );

  // A person's load on the roadmap is read with the planning, the projects and the portfolio reports.
  const canSeeRoadmap = !!reference && hasLevel('portfolio_planning', 'reader') && hasLevel('portfolio_projects', 'reader')
    && hasLevel('portfolio_reports', 'reader');
  const showActions = !isLoading && !unavailable && (canEdit || canDelete || canSeeRoadmap);
  const actions = showActions ? (
    <>
      {canSeeRoadmap && reference && <RoadmapLinkButton kind="contributor" reference={reference} />}
      {canEdit && (
        <Button variant="action" onClick={() => setAddSkillOpen(true)}>
          {t('portfolio:workspace.contributor.actions.addSkill')}
        </Button>
      )}
      {canDelete && (
        <DeleteIconButton onClick={handleDelete} />
      )}
      <CloseRecordButton onClose={handleBack} />
    </>
  ) : undefined;

  if (unavailable && isNotFound(loadError)) {
    return (
      <RecordNotFound
        message={t('portfolio:workspace.contributor.states.notFound')}
        listPath="/portfolio/contributors"
      />
    );
  }

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <PortfolioDetailWorkspaceShell
        notices={error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>
          : unavailable && loadError ? <Alert severity="error">{getApiErrorMessage(loadError, t, t('common:messages.loadFailed'))}</Alert> : undefined}
        activeTab={activeTab}
        tabs={tabs}
        onTabChange={(next) => { void handleTabChange(next); }}
        onTabClick={rememberTab}
        drawerStorageKey="kanap.contributors.drawerOpen"
        initialDrawerOpen={initialDrawerOpenRef.current}
        backLabel={isSelfRoute ? t('nav:breadcrumbs.settings') : t('nav:breadcrumbs.contributors')}
        onBack={() => { void handleBack(); }}
        title={contributorTitle}
        titleFallback={t('portfolio:workspace.contributor.titleFallback')}
        itemReference={reference}
        onCopyReference={reference ? () => { void navigator.clipboard?.writeText(reference); } : undefined}
        nav={nav}
        metadata={isLoading || unavailable ? undefined : metadata}
        saveStatus={isLoading || unavailable ? undefined : saveStatus}
        actions={actions}
        properties={isLoading || unavailable ? null : (
          <ContributorPropertiesDrawer
            values={drawerValues}
            teams={teams}
            employmentTypes={employmentTypes}
            sources={classificationData?.sources ?? []}
            categories={classificationData?.categories ?? []}
            streams={classificationData?.streams ?? []}
            managerName={managerName}
            contributorUserId={view.user_id || null}
            showTeam={!isSelfRoute}
            canEdit={canEdit}
            canManageTeams={canManageTeams}
            canEditJobTitle={canEditJobTitle}
            jobTitleFromEntra={jobTitleFromEntra}
            canReadCompanies={canReadCompanies}
            onChange={(partial) => patch(partial)}
            onManagerPicked={(id, name) => setPickedManager(id && name ? { id, name } : null)}
            dailyCost={canReadRates && member?.id ? (
              <ContributorDailyCostRow
                key={member.id}
                contributorId={String(member.id)}
                employmentTypeId={drawerValues.employment_type_id}
                employmentTypes={employmentTypes}
                canEdit={hasLevel('portfolio_costs', 'admin')}
                onStatusChange={setRateSaveStatus}
              />
            ) : undefined}
          />
        )}
      >
        {!isLoading && !unavailable && activeTab === 'general' && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: 900 }}>
            <Box>
              <Box sx={(theme) => ({ ...taskDetailTypography.sectionLabel, color: theme.palette.kanap.text.tertiary, mb: '6px' })}>
                {t('portfolio:workspace.contributor.sections.notes')}
              </Box>
              <ContributorNotesField
                key={member?.id ?? 'new'}
                value={view.notes ?? ''}
                onChange={(next) => patch({ notes: next })}
                readOnly={!canEdit}
                placeholder={t('portfolio:workspace.contributor.placeholders.notes')}
              />
            </Box>

            {canViewTime && (
              <Box>
                <Box sx={(theme) => ({ ...taskDetailTypography.sectionLabel, color: theme.palette.kanap.text.tertiary, mb: '6px' })}>
                  {t('portfolio:workspace.contributor.sections.timeStatistics')}
                </Box>
                <Box sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.primary, mb: '12px' })}>
                  {t('portfolio:workspace.contributor.values.averageMonthlyProjectEffort', {
                    value: formatFigure(timeStats?.averageProjectDays ?? 0, locale, 1),
                  })}
                </Box>
                {timeStats && (hasMonthlyLoad ? (
                  <ChartCard
                    title={t('portfolio:workspace.contributor.sections.monthlyEffort')}
                    height={280}
                    options={{
                      data: timeStats.monthly.map((m) => ({
                        month: formatMonth(m.yearMonth, locale),
                        project: m.projectDays,
                        other: m.otherDays,
                        total: m.totalDays,
                      })),
                      series: [
                        { type: 'line', xKey: 'month', yKey: 'total', yName: t('portfolio:workspace.contributor.chart.total') },
                        { type: 'line', xKey: 'month', yKey: 'project', yName: t('portfolio:workspace.contributor.chart.project') },
                        { type: 'line', xKey: 'month', yKey: 'other', yName: t('portfolio:workspace.contributor.chart.other') },
                      ],
                      axes: [
                        { type: 'category', position: 'bottom' },
                        {
                          type: 'number',
                          position: 'left',
                          title: { text: t('portfolio:workspace.contributor.chart.manDays') },
                          label: { formatter: (point: { value: number }) => formatFigure(point.value, locale, 1) },
                        },
                      ],
                      legend: { enabled: true, position: 'bottom' },
                    }}
                  />
                ) : (
                  <Box sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.tertiary })}>
                    {t('portfolio:workspace.contributor.states.noTimeData')}
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        )}

        {!isLoading && !unavailable && activeTab === 'skills' && (
          <ContributorSkillsTab
            allSkills={skillsData?.items ?? []}
            selectedSkills={skills}
            canEdit={canEdit}
            onRemove={handleRemoveSkill}
            onLevelChange={handleLevelChange}
          />
        )}

        {activeTab === 'time-logged' && member?.id && <ContributorTimeLog contributorId={member.id} />}

        {activeTab === RECORD_HISTORY_TAB_KEY && member?.id && (
          <WorkspaceTabBoundary resetKey={activeTab} onRetry={historyTab.retry}>
            <React.Suspense fallback={null}>
              <HistoryTab key={member.id} table="portfolio_team_member_configs" recordId={member.id} />
            </React.Suspense>
          </WorkspaceTabBoundary>
        )}
      </PortfolioDetailWorkspaceShell>
      <AddSkillDialog
        open={addSkillOpen}
        options={addableSkills}
        onClose={() => setAddSkillOpen(false)}
        onAdd={handleAddSkill}
      />
    </Box>
  );
}
