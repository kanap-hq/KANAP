import TextTooltip from '../../components/workspace/TextTooltip';
import React from 'react';
import {
  Alert,
  Box,
  Button,
  IconButton,
  Typography,
  useMediaQuery,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import HubOutlinedIcon from '@mui/icons-material/HubOutlined';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { useKanapDialogs } from '../../components/design';
import { type IntegratedDocumentEditorHandle } from '../../components/IntegratedDocumentEditor';
import RecordDeleteButton from '../../components/workspace/RecordDeleteButton';
import SendLinkButton from '../../components/workspace/SendLinkButton';
import InterfaceInstancesTab from './components/interface-instances/InterfaceInstancesTab';
import RouteChangeDialog from './components/interface-changes-route/RouteChangeDialog';
import { routeChangeOf, routePreviewRequired } from './components/interface-changes-route/routeChange';
import type { InterfaceRouteChangeCommand } from '../../api/endpoints/interfaceChanges';
import ApplicationCompanyRemovalDialog, { companyRemovalOf, type CompanyRemoval } from './components/ApplicationCompanyRemovalDialog';
import type {
  InterfaceCompany,
  InterfaceDataResidency,
  InterfaceDependency,
  InterfaceDetail,
  InterfaceKeyIdentifier,
  InterfaceLink,
  InterfaceOwner,
} from './components/interface-workspace/types';
import PortfolioDetailWorkspaceShell, {
  type PortfolioDetailWorkspaceTab,
} from '../portfolio/workspace/PortfolioDetailWorkspaceShell';
import InterfaceFlowTab from './workspace/InterfaceFlowTab';
import InterfaceMappingTab, { type InterfaceMappingTabHandle } from './workspace/InterfaceMappingTab';
import InterfaceMetadataBar from './workspace/InterfaceMetadataBar';
import InterfaceOverviewTab from './workspace/InterfaceOverviewTab';
import InterfacePropertyPanel, { type InterfaceTextRefusals } from './workspace/InterfacePropertyPanel';
import InterfaceRelationsTab from './workspace/InterfaceRelationsTab';
import { useTranslation } from 'react-i18next';
import { getApiErrorMessage, isDuplicateError } from '../../utils/apiErrorMessage';
import { useInterfaceItemNav } from '../../hooks/useModuleItemNav';
import { useRecordTab } from '../../hooks/useRecordTab';
import { interfaceTargetSort, readInstanceSelection, writeInstanceSelection } from './components/interface-selection/instanceSelection';
import { useRecentlyViewed } from '../workspace/hooks/useRecentlyViewed';
import { carryListFilters, parseListFilters } from '../../lib/listContext';
import { useListFilters } from '../../hooks/useListContextSearch';
import { RECORD_HISTORY_TAB_KEY } from '../../components/history/recordHistoryTabKey';
import { WorkspaceTabBoundary, retryableLazy } from '../../components/workspace/WorkspaceTabBoundary';
import { dropRefusals, joinRefusals, CreationActions, focusWhenMounted, saveEditsSince, useCreationReturn, useDraftCreation, useMissingMarks } from '../../components/workspace/creation';
import { noteCreationWrite } from '../../components/workspace/creation/creationFieldFocus';
import { useCreationPresence } from '../../components/workspace/creation/creationDeparture';
import RecordNotFound, { isNotFound } from '../../components/workspace/RecordNotFound';
import { useLeaveGuard } from '../../hooks/leaveGuard';
import { useRecordSaveStatus } from '../../hooks/useRecordSaveStatus';

type WorkspaceTabKey = 'overview' | 'flow' | 'environments' | 'data-mapping' | 'relations' | typeof RECORD_HISTORY_TAB_KEY;
type LegacyTabKey = 'specification' | 'mapping' | 'technical' | 'functional' | 'ownership' | 'compliance';
type RouteTabKey = WorkspaceTabKey | LegacyTabKey;

const WORKSPACE_TABS = new Set<WorkspaceTabKey>([
  'overview',
  'flow',
  'environments',
  'data-mapping',
  'relations',
  RECORD_HISTORY_TAB_KEY,
]);

// The History tab loads with its tab; a failed chunk shows a retry button in its place.
const historyTab = retryableLazy(() => import('../../components/history/RecordHistoryTab'));
const HistoryTab = historyTab.Component;

const LEGACY_ROUTE_MAP: Record<LegacyTabKey, WorkspaceTabKey> = {
  specification: 'overview',
  mapping: 'data-mapping',
  technical: 'flow',
  functional: 'overview',
  ownership: 'overview',
  compliance: 'overview',
};

const INTERFACE_REFERENCE_ROUTE_RE = /^INT-\d+(?:-.+)?$/i;

function normalizeUrl(raw: string) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function cloneState<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function createInitialForm(): Partial<InterfaceDetail> {
  return {
    interface_id: '',
    name: '',
    specification_markdown: '',
    business_process_id: null,
    business_purpose: '',
    source_application_id: '',
    target_application_id: '',
    interface_type: null,
    data_category: null,
    integration_route_type: 'direct',
    lifecycle: 'active',
    overview_notes: null,
    criticality: '',
    impact_of_failure: null,
    business_objects: null,
    main_use_cases: null,
    functional_rules: null,
    core_transformations_summary: null,
    error_handling_summary: null,
    data_class: '',
    contains_pii: false,
    pii_description: null,
    typical_data: null,
    audit_logging: null,
    security_controls_summary: null,
    middleware_application_ids: [],
    owners: [],
    companies: [],
    dependencies: [],
    key_identifiers: [],
    data_residency: [],
    links: [],
    attachments: [],
    legs: [],
  };
}

function buildCreatePayload(current: Partial<InterfaceDetail>) {
  return {
    interface_id: String(current.interface_id || '').trim() || null,
    name: String(current.name || '').trim(),
    specification_markdown: String(current.specification_markdown || '').trim() || null,
    business_process_id: current.business_process_id || null,
    business_purpose: String(current.business_purpose || current.name || '').trim(),
    source_application_id: current.source_application_id,
    target_application_id: current.target_application_id,
    interface_type: current.interface_type || null,
    data_category: current.data_category || null,
    integration_route_type: current.integration_route_type || 'direct',
    lifecycle: current.lifecycle || 'active',
    overview_notes: current.overview_notes ?? null,
    criticality: current.criticality || null,
    impact_of_failure: current.impact_of_failure ?? null,
    business_objects: current.business_objects ?? null,
    main_use_cases: current.main_use_cases ?? null,
    functional_rules: current.functional_rules ?? null,
    core_transformations_summary: current.core_transformations_summary ?? null,
    error_handling_summary: current.error_handling_summary ?? null,
    data_class: current.data_class || null,
    contains_pii: !!current.contains_pii,
    pii_description: current.pii_description ?? null,
    typical_data: current.typical_data ?? null,
    audit_logging: current.audit_logging ?? null,
    security_controls_summary: current.security_controls_summary ?? null,
    middleware_application_ids: (current.middleware_application_ids || []) as string[],
  };
}

type CreatePayload = ReturnType<typeof buildCreatePayload>;
/** What a draft can change while it is written: the fields sent with it, and the lists written after it. */
const DRAFT_LISTS = ['owners', 'companies', 'dependencies', 'key_identifiers', 'data_residency', 'links'] as const;
const DRAFT_FIELDS = [...Object.keys(buildCreatePayload({})) as Array<keyof CreatePayload>, ...DRAFT_LISTS];

/** The specification of an interface already written: its document takes the text, under its edit lock. */
async function writeSpecification(interfaceId: string, text: string) {
  const endpoint = `/interfaces/${interfaceId}/integrated-documents/specification`;
  const lock = await api.post<{ lock_token: string }>(`${endpoint}/locks`);
  const headers = { 'X-Lock-Token': lock.data.lock_token };
  try {
    const document = await api.get<{ revision: number }>(endpoint);
    await api.patch(endpoint, { content_markdown: text, revision: document.data.revision, save_mode: 'autosave' }, { headers });
  } finally {
    await api.delete(`${endpoint}/locks`, { headers }).catch(() => undefined);
  }
}

export default function InterfaceWorkspacePage() {
  const { t } = useTranslation(['it', 'common']);
  const dialogs = useKanapDialogs();
  const { hasLevel } = useAuth();
  const { params, rememberTab } = useRecordTab('interface');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { addToRecent } = useRecentlyViewed();

  const canManage = hasLevel('applications', 'member');
  const canDelete = hasLevel('applications', 'admin');
  const idParam = String(params.id || '');
  const isCreate = idParam === 'new';
  const id = idParam;
  const isInterfaceReferenceRoute = INTERFACE_REFERENCE_ROUTE_RE.test(idParam);
  const narrowWorkspace = useMediaQuery('(max-width: 1240px)', { noSsr: true });
  const rawRouteTab = (params.tab as RouteTabKey | undefined) || 'overview';
  const routeTab: WorkspaceTabKey = WORKSPACE_TABS.has(rawRouteTab as WorkspaceTabKey)
    ? rawRouteTab as WorkspaceTabKey
    : LEGACY_ROUTE_MAP[rawRouteTab as LegacyTabKey] || 'overview';
  // Read once the draft is written: the person may have opened another tab meanwhile.
  const routeTabRef = React.useRef(routeTab);
  routeTabRef.current = routeTab;

  const [createForm, setCreateForm] = React.useState<Partial<InterfaceDetail>>(createInitialForm);
  // The draft as last written, read by Create and the creation in the same event as a title commit.
  const createFormRef = React.useRef<Partial<InterfaceDetail>>(createForm);
  const [data, setData] = React.useState<InterfaceDetail | null>(null);
  const dataRef = React.useRef<InterfaceDetail | null>(null);
  const specificationEditorRef = React.useRef<IntegratedDocumentEditorHandle>(null);
  const mappingEditorRef = React.useRef<InterfaceMappingTabHandle>(null);
  const [createDirty, setCreateDirty] = React.useState(false);
  const [mappingDirty, setMappingDirty] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [refusals, setRefusals] = React.useState<InterfaceTextRefusals>({});
  const [createTitleError, setCreateTitleError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const { status: saveStatus, track } = useRecordSaveStatus(id);

  const replaceCurrent = React.useCallback((next: Partial<InterfaceDetail> | InterfaceDetail | null) => {
    if (isCreate) {
      createFormRef.current = (next || createInitialForm()) as Partial<InterfaceDetail>;
      setCreateForm(createFormRef.current);
      return;
    }
    dataRef.current = (next || null) as InterfaceDetail | null;
    setData((next || null) as InterfaceDetail | null);
  }, [isCreate]);

  const applyLocalUpdater = React.useCallback((
    updater: (prev: Partial<InterfaceDetail>) => Partial<InterfaceDetail>,
    options?: { markCreateDirty?: boolean },
  ) => {
    if (isCreate) {
      createFormRef.current = updater((createFormRef.current || {}) as Partial<InterfaceDetail>);
      setCreateForm(createFormRef.current);
      if (options?.markCreateDirty) {
        setCreateDirty(true);
      }
      return;
    }
    const base = (dataRef.current || data || {}) as Partial<InterfaceDetail>;
    const next = updater(base);
    dataRef.current = next as InterfaceDetail;
    setData(next as InterfaceDetail);
  }, [data, isCreate]);

  const applyLocalPatch = React.useCallback((
    patch: Partial<InterfaceDetail>,
    options?: { markCreateDirty?: boolean },
  ) => {
    applyLocalUpdater((prev) => ({ ...prev, ...patch }), options);
  }, [applyLocalUpdater]);

  const getCurrentState = React.useCallback(() => (
    (isCreate ? createForm : (dataRef.current || data || {})) as Partial<InterfaceDetail>
  ), [createForm, data, isCreate]);

  const routeMatchesLoadedInterface = React.useMemo(() => {
    if (isCreate || !data) return false;
    if (idParam === data.id) return true;
    const routeKey = idParam.toUpperCase();
    const reference = data.interface_reference?.toUpperCase();
    const legacyCode = data.interface_id?.toUpperCase();
    return (!!reference && (routeKey === reference || routeKey.startsWith(`${reference}-`)))
      || (!!legacyCode && routeKey === legacyCode);
  }, [data, idParam, isCreate]);
  const current = (isCreate ? createForm : routeMatchesLoadedInterface ? data : null) as InterfaceDetail | null;
  const interfaceApiId = !isCreate ? (current?.id || (!isInterfaceReferenceRoute ? idParam : '')) : '';
  const workspaceRouteId = current?.interface_reference || (isCreate ? 'new' : idParam);
  const navSort = searchParams.get('sort') || null;
  const navQ = searchParams.get('q') || null;
  // The list drops a filter on the business process for a person who does not read them: prev/next
  // walks the same rows, from the address or from saved filters (`ctx`).
  const canReadProcesses = hasLevel('business_processes', 'reader');
  const listFilters = useListFilters(searchParams);
  const { business_process_id: processFilter, ...readableFilters } = (canReadProcesses ? null : parseListFilters(listFilters.filters)) ?? {};
  const navFilters = processFilter
    ? (Object.keys(readableFilters).length > 0 ? JSON.stringify(readableFilters) : null)
    : searchParams.get('filters') || null;
  const navSelection = readInstanceSelection(searchParams);
  const nav = useInterfaceItemNav({
    id: interfaceApiId,
    sort: navSort ? interfaceTargetSort(navSort) : navSort,
    q: navQ,
    filters: navFilters,
    ...(processFilter ? { ctx: null } : {}),
    extraParams: { view: 'usages', ...navSelection },
    enabled: canReadProcesses || listFilters.ready,
  });
  const routeEntityKey = routeMatchesLoadedInterface && data?.id ? data.id : idParam;

  React.useEffect(() => {
    setMappingDirty(false);
  }, [routeEntityKey]);

  const [notFound, setNotFound] = React.useState(false);
  const latestLoad = React.useRef(0);
  const load = React.useCallback(async () => {
    if (isCreate) return;
    const request = ++latestLoad.current;
    setLoading(true);
    setError(null);
    setRefusals({});
    setNotFound(false);
    try {
      const response = await api.get<InterfaceDetail>(`/interfaces/${id}`, {
        params: { include: 'relations,legs' },
      });
      if (request !== latestLoad.current) return;
      setData(response.data);
      dataRef.current = response.data;
    } catch (loadError: any) {
      if (request !== latestLoad.current) return;
      setError(getApiErrorMessage(loadError, t, t('messages.loadInterfaceFailed')));
      setNotFound(isNotFound(loadError));
      setData(null);
      dataRef.current = null;
    } finally {
      if (request === latestLoad.current) setLoading(false);
    }
  }, [id, isCreate, t]);

  React.useEffect(() => {
    if (!params.tab) {
      const qs = searchParams.toString();
      navigate(`/it/interfaces/${workspaceRouteId}/overview${qs ? '?' + qs : ''}`, { replace: true });
      return;
    }

    const legacyRoute = !WORKSPACE_TABS.has(rawRouteTab as WorkspaceTabKey)
      ? LEGACY_ROUTE_MAP[rawRouteTab as LegacyTabKey]
      : null;
    if (legacyRoute) {
      const qs = searchParams.toString();
      navigate(`/it/interfaces/${workspaceRouteId}/${legacyRoute}${qs ? '?' + qs : ''}`, { replace: true });
      return;
    }

    if (!WORKSPACE_TABS.has(rawRouteTab as WorkspaceTabKey)) {
      navigate(`/it/interfaces/${workspaceRouteId}/overview`, { replace: true });
      return;
    }

    // A new interface opens on Flow, where its required fields are; the other tabs wait for Create.
    if (isCreate && rawRouteTab !== 'overview' && rawRouteTab !== 'flow') {
      navigate(`/it/interfaces/${workspaceRouteId}/flow`, { replace: true });
    }
  }, [isCreate, navigate, params.tab, rawRouteTab, searchParams, workspaceRouteId]);

  React.useEffect(() => {
    if (isCreate || routeMatchesLoadedInterface) return;
    void load();
  }, [isCreate, load, routeMatchesLoadedInterface]);

  React.useEffect(() => {
    if (isCreate || !data?.interface_reference) return;
    if (!routeMatchesLoadedInterface) return;
    if (idParam.toUpperCase() === data.interface_reference.toUpperCase()) return;
    const qs = searchParams.toString();
    window.history.replaceState(null, '', `/it/interfaces/${data.interface_reference}/${routeTab}${qs ? `?${qs}` : ''}`);
  }, [data?.interface_reference, idParam, isCreate, navigate, routeMatchesLoadedInterface, routeTab, searchParams]);

  React.useEffect(() => {
    if (data?.id && data?.name) {
      addToRecent('interface', data.id, data.name, data.interface_reference || undefined);
    }
  }, [addToRecent, data?.id, data?.interface_reference, data?.name]);

  // A route, source, target or middleware the server only takes with its preview: the change asked for.
  const [routeChange, setRouteChange] = React.useState<InterfaceRouteChangeCommand | null>(null);
  /** Resolves `false` when nothing was written: the route change waits for its preview. */
  const writePatch = React.useCallback(async (patch: Partial<InterfaceDetail>): Promise<void | false> => {
    setRefusals((prev) => dropRefusals(prev, patch));
    if (isCreate) {
      applyLocalPatch(patch, { markCreateDirty: true });
      if (patch.name !== undefined && String(patch.name).trim()) setCreateTitleError(null);
      return;
    }
    if (!canManage) {
      throw new Error(t('messages.saveInterfaceFailed'));
    }
    if (!interfaceApiId) {
      throw new Error(t('messages.saveInterfaceFailed'));
    }

    const previous = cloneState(getCurrentState());
    applyLocalPatch(patch);

    try {
      await api.patch(`/interfaces/${interfaceApiId}`, patch);
      const needsDetailRefresh = ['integration_route_type', 'source_application_id', 'target_application_id', 'business_process_id']
        .some((key) => Object.prototype.hasOwnProperty.call(patch, key));
      if (needsDetailRefresh) {
        const response = await api.get<InterfaceDetail>(`/interfaces/${interfaceApiId}`, { params: { include: 'relations,legs' } });
        replaceCurrent(response.data);
      }
    } catch (panelError) {
      // A change the server takes only with its preview: the interface is read again as the server
      // holds it, and the change asked for opens on its preview (or is said not possible from here).
      if (previous.id && routePreviewRequired(panelError)) {
        const asked = routeChangeOf(previous.id, patch);
        // The read clears the page's error first: the sentence follows it.
        void load();
        if (asked) setRouteChange(asked);
        else setError(t('workspace.interface.routeChange.notPossible'));
        return false;
      }
      replaceCurrent(previous);
      throw panelError;
    }
  }, [applyLocalPatch, canManage, getCurrentState, interfaceApiId, isCreate, load, replaceCurrent, t]);

  // The top bar says the interface's saves: Saving while one is on its way, then Saved. What a draft
  // holds is not a save, and a draft shows no save state anyway.
  const persistPatch = React.useCallback(
    async (patch: Partial<InterfaceDetail>) => { await (isCreate ? writePatch(patch) : track(writePatch(patch))); },
    [isCreate, track, writePatch],
  );

  const persistOwners = React.useCallback(async (ownerType: 'business' | 'it', userIds: string[]) => {
    const current = getCurrentState();
    const otherOwners = ((current.owners || []) as InterfaceOwner[]).filter((owner) => owner.owner_type !== ownerType);
    const nextOwners: InterfaceOwner[] = [
      ...otherOwners,
      ...Array.from(new Set(userIds.filter(Boolean))).map((userId) => ({ owner_type: ownerType, user_id: userId })),
    ];

    if (isCreate) {
      applyLocalPatch({ owners: nextOwners }, { markCreateDirty: true });
      return;
    }
    if (!canManage) {
      throw new Error(t('messages.saveInterfaceFailed'));
    }
    if (!interfaceApiId) {
      throw new Error(t('messages.saveInterfaceFailed'));
    }

    const previous = cloneState(current);
    applyLocalPatch({ owners: nextOwners });
    try {
      const payload = nextOwners
        .filter((owner) => owner.user_id)
        .map((owner) => ({ user_id: owner.user_id, owner_type: owner.owner_type }));
      await api.post(`/interfaces/${interfaceApiId}/owners/bulk-replace`, { owners: payload });
    } catch (panelError) {
      replaceCurrent(previous);
      throw panelError;
    }
  }, [applyLocalPatch, canManage, getCurrentState, interfaceApiId, isCreate, replaceCurrent, t]);

  // A restriction that would leave bindings out of rule is not written until the person has read
  // what goes with it: the window, then the same write with the fingerprint of what it showed.
  const [companyRemoval, setCompanyRemoval] = React.useState<{ companyIds: string[]; removal: CompanyRemoval; changed: boolean } | null>(null);
  const [companyRemovalWorking, setCompanyRemovalWorking] = React.useState(false);
  const persistCompanies = React.useCallback(async (companyIds: string[], removalFingerprint?: string) => {
    const uniqueIds = Array.from(new Set(companyIds.filter(Boolean)));
    const nextRows: InterfaceCompany[] = uniqueIds.map((company_id) => ({ company_id }));

    if (isCreate) {
      applyLocalPatch({ companies: nextRows }, { markCreateDirty: true });
      return;
    }
    if (!canManage) {
      throw new Error(t('messages.saveInterfaceFailed'));
    }
    if (!interfaceApiId) {
      throw new Error(t('messages.saveInterfaceFailed'));
    }

    const previous = cloneState(getCurrentState());
    applyLocalPatch({ companies: nextRows });
    try {
      await api.post(
        `/interfaces/${interfaceApiId}/companies/bulk-replace`,
        removalFingerprint ? { company_ids: uniqueIds, removal_fingerprint: removalFingerprint } : { company_ids: uniqueIds },
      );
      setCompanyRemoval(null);
      // The companies shown (the restriction's names and flags, or the computed ones) are the server's.
      const refreshed = await api.get<InterfaceDetail>(`/interfaces/${interfaceApiId}`, { params: { include: 'relations,legs' } }).catch(() => null);
      if (refreshed) replaceCurrent(refreshed.data);
    } catch (saveError) {
      replaceCurrent(previous);
      const asked = companyRemovalOf(saveError);
      if (asked) {
        setCompanyRemoval({ companyIds: uniqueIds, ...asked });
        return;
      }
      throw saveError;
    }
  }, [applyLocalPatch, canManage, getCurrentState, interfaceApiId, isCreate, replaceCurrent, t]);
  const confirmCompanyRemoval = React.useCallback(async () => {
    if (!companyRemoval) return;
    setCompanyRemovalWorking(true);
    try {
      await persistCompanies(companyRemoval.companyIds, companyRemoval.removal.fingerprint ?? undefined);
    } catch (confirmError) {
      setCompanyRemoval(null);
      setError(getApiErrorMessage(confirmError, t, t('messages.saveInterfaceFailed')));
    } finally {
      setCompanyRemovalWorking(false);
    }
  }, [companyRemoval, persistCompanies, t]);

  const persistDataResidency = React.useCallback(async (codes: string[]) => {
    const uniqueCodes = Array.from(new Set(
      codes.map((code) => String(code || '').trim().toUpperCase()).filter((code) => code.length === 2),
    ));
    const nextRows: InterfaceDataResidency[] = uniqueCodes.map((country_iso) => ({ country_iso }));

    if (isCreate) {
      applyLocalPatch({ data_residency: nextRows }, { markCreateDirty: true });
      return;
    }
    if (!canManage) {
      throw new Error(t('messages.saveInterfaceFailed'));
    }
    if (!interfaceApiId) {
      throw new Error(t('messages.saveInterfaceFailed'));
    }

    const previous = cloneState(getCurrentState());
    applyLocalPatch({ data_residency: nextRows });
    try {
      await api.post(`/interfaces/${interfaceApiId}/data-residency/bulk-replace`, { countries: uniqueCodes });
    } catch (saveError) {
      replaceCurrent(previous);
      throw saveError;
    }
  }, [applyLocalPatch, canManage, getCurrentState, interfaceApiId, isCreate, replaceCurrent, t]);

  /** `edits`: on an interface already written, the lists among them go whole, emptied ones included. */
  const persistAdditionalState = React.useCallback(async (
    interfaceId: string,
    current: Partial<InterfaceDetail>,
    edits?: Partial<InterfaceDetail>,
  ) => {
    const companies = Array.from(new Set(
      ((current.companies || []) as InterfaceCompany[])
        .map((item) => item.company_id)
        .filter((item) => typeof item === 'string' && item.trim() !== ''),
    ));

    const dependencies = (current.dependencies || []) as InterfaceDependency[];
    const upstreamIds = dependencies
      .filter((item) => item.direction === 'upstream')
      .map((item) => item.related_interface_id)
      .filter((item) => typeof item === 'string' && item.trim() !== '');
    const downstreamIds = dependencies
      .filter((item) => item.direction === 'downstream')
      .map((item) => item.related_interface_id)
      .filter((item) => typeof item === 'string' && item.trim() !== '');

    const keyIdentifiers = ((current.key_identifiers || []) as InterfaceKeyIdentifier[])
      .filter((item) => String(item.source_identifier || '').trim() || String(item.destination_identifier || '').trim())
      .map((item) => ({
        source_identifier: String(item.source_identifier || '').trim(),
        destination_identifier: String(item.destination_identifier || '').trim(),
        identifier_notes: String(item.identifier_notes || '').trim() || null,
      }))
      .filter((item) => item.source_identifier || item.destination_identifier);

    const countries = Array.from(new Set(
      ((current.data_residency || []) as InterfaceDataResidency[])
        .map((item) => String(item.country_iso || '').toUpperCase())
        .filter((item) => item.length === 2),
    ));

    const links = ((current.links || []) as InterfaceLink[])
      .filter((item) => String(item.url || '').trim())
      .map((item) => ({
        kind: String(item.kind || 'functional').trim() || 'functional',
        description: String(item.description || '').trim() || null,
        url: normalizeUrl(item.url),
      }));

    const owners = ((current.owners || []) as InterfaceOwner[])
      .filter((owner) => owner.user_id)
      .map((owner) => ({ user_id: owner.user_id, owner_type: owner.owner_type }));

    // A new interface has none of these: only the lists the draft filled are written.
    const goes = (list: typeof DRAFT_LISTS[number], filled: boolean) => (edits ? list in edits : filled);
    await Promise.all([
      goes('owners', owners.length > 0) && api.post(`/interfaces/${interfaceId}/owners/bulk-replace`, { owners }),
      goes('companies', companies.length > 0) && api.post(`/interfaces/${interfaceId}/companies/bulk-replace`, { company_ids: companies }),
      goes('dependencies', upstreamIds.length > 0 || downstreamIds.length > 0) && api.post(`/interfaces/${interfaceId}/dependencies/bulk-replace`, {
        upstream_ids: upstreamIds,
        downstream_ids: downstreamIds,
      }),
      goes('key_identifiers', keyIdentifiers.length > 0) && api.post(`/interfaces/${interfaceId}/key-identifiers/bulk-replace`, { items: keyIdentifiers }),
      goes('data_residency', countries.length > 0) && api.post(`/interfaces/${interfaceId}/data-residency/bulk-replace`, { countries }),
      goes('links', links.length > 0) && api.post(`/interfaces/${interfaceId}/links/bulk-replace`, { links }),
    ]);
  }, []);

  const listContextParams = React.useMemo(() => {
    const sp = new URLSearchParams();
    const sort = searchParams.get('sort');
    const q = searchParams.get('q');
    if (sort) sp.set('sort', sort);
    if (q) sp.set('q', q);
    carryListFilters(sp, searchParams);
    return writeInstanceSelection(sp, readInstanceSelection(searchParams));
  }, [searchParams]);

  const listPath = `/it/interfaces${listContextParams.toString() ? `?${listContextParams.toString()}` : ''}`;
  // Where the creation started: a new interface created, cancelled or left goes back there.
  const creationReturn = useCreationReturn(listPath);
  // The draft creates the interface once it has its title and both applications:
  // the page moves to it, every tab open, with Done and Cancel. Create on a complete draft creates it
  // the same way.
  const onDraft = useCreationPresence(isCreate);
  const creation = useDraftCreation({
    isCreate,
    family: 'interfaces',
    apiBase: '/interfaces',
    recordId: data?.id ?? null,
    listPath,
    returnTo: creationReturn,
    recordLabel: t('workspace.interface.creation.record'),
    queryKeyPrefixes: ['interfaces'],
    onError: setError,
    ready: () => isComplete(createFormRef.current),
    post: async () => {
      setError(null);
      setRefusals({});
      const draft = createFormRef.current;
      try {
        const response = await api.post<InterfaceDetail & { creation_token: string }>('/interfaces', buildCreatePayload(draft));
        const { creation_token: token, ...created } = response.data;
        if (!created?.id) {
          setError(t('workspace.interface.create.noIdentifier'));
          return null;
        }
        // From here the interface exists: whatever is refused, the page moves to it and says why.
        // It moves with its data in hand; without it, the page loads it. A person who has left for
        // another interface keeps that one on screen.
        const read = async () => {
          const response = await api.get<InterfaceDetail>(`/interfaces/${created.id}`, { params: { include: 'relations,legs' } }).catch(() => null);
          if (!onDraft()) return;
          dataRef.current = response?.data ?? null;
          setData(dataRef.current);
        };
        // A refused text is said on its field, which keeps it; any other refusal above the page.
        const refuse = (e: unknown, field?: string) => {
          const message = isDuplicateError(e) ? t('messages.interfaceCodeTaken') : getApiErrorMessage(e, t, t('messages.saveInterfaceFailed'));
          if (field === 'interface_id' || field === 'pii_description') setRefusals((prev) => ({ ...prev, [field]: message }));
          else setError((prev) => joinRefusals(prev, message));
        };
        await persistAdditionalState(created.id, draft).catch(refuse);
        await read();
        // What was typed since the draft was sent (the next field, while the interface was written)
        // is saved on the interface.
        await saveEditsSince({
          sent: draft,
          now: () => createFormRef.current,
          fields: DRAFT_FIELDS,
          save: async (edits) => {
            const state = { ...draft, ...edits };
            const { specification_markdown: specification, ...payload } = buildCreatePayload(state);
            const patch = Object.fromEntries(Object.entries(payload).filter(([field]) => field in edits));
            // The text first: a field refused after it does not lose it.
            if ('specification_markdown' in edits) await writeSpecification(created.id, specification ?? '');
            if (Object.keys(patch).length > 0) await api.patch(`/interfaces/${created.id}`, patch);
            await persistAdditionalState(created.id, state, edits);
            await read();
          },
          refuse,
        });
        // The specification being typed goes on in the interface's own editor: the cursor waits for it
        // where the keys are kept.
        if (onDraft() && document.activeElement?.closest('[data-creation-description]')) noteCreationWrite();
        setCreateDirty(false);
        const qs = searchParams.toString();
        return { id: created.id, token, path: `/it/interfaces/${created.interface_reference || created.id}/${routeTabRef.current}${qs ? `?${qs}` : ''}` };
      } catch (saveError: any) {
        // The code is the one value two interfaces cannot share.
        if (isDuplicateError(saveError)) setRefusals({ interface_id: t('messages.interfaceCodeTaken') });
        else setError(getApiErrorMessage(saveError, t, t('messages.saveInterfaceFailed')));
        return null;
      }
    },
  });

  // Nothing is written before Create: leaving a draft that holds something asks first.
  const confirmDiscard = React.useCallback(() => dialogs.confirm({
    title: t('workspace.interface.discardDialog.title'),
    message: t('workspace.interface.discardDialog.message'),
    confirmLabel: t('common:buttons.discard'),
    intent: 'danger',
  }), [dialogs, t]);
  const canLeaveMapping = React.useCallback(async () => !mappingDirty || dialogs.confirm({
    title: t('workspace.interface.exchange.discard'), message: t('workspace.interface.exchange.discardText'),
    confirmLabel: t('common:buttons.discard'), intent: 'danger',
  }), [mappingDirty, dialogs, t]);
  // While it is being written there is no draft to drop: the record is kept, with what was typed.
  useLeaveGuard(() => isCreate && createDirty && !creation.writing, confirmDiscard);

  const closeWorkspace = React.useCallback(async () => {
    if (isCreate) {
      // The draft is being written: the page moves to the interface, where Cancel deletes it.
      if (creation.writing) return;
      if (createDirty && !(await confirmDiscard())) return;
      navigate(creationReturn);
      return;
    }
    if (mappingDirty && !(await canLeaveMapping())) return;
    navigate(listPath);
  }, [mappingDirty, canLeaveMapping, confirmDiscard, createDirty, creation.writing, creationReturn, isCreate, listPath, navigate]);

  // `instance` opens one instance of the Environments tab of this interface: it does not follow to another tab or interface.
  const queryWithoutInstance = React.useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete('instance');
    next.delete('rule');
    next.delete('mappingOutput');
    next.delete('message');
    return next.toString();
  }, [searchParams]);

  const handleTabChange = React.useCallback((nextTab: string) => {
    if (nextTab === routeTab) return;
    const qs = queryWithoutInstance();
    // A new interface's draft is one place: its tabs replace each other in the history, and the
    // written interface then replaces them all (`useDraftCreation`).
    navigate(`/it/interfaces/${workspaceRouteId}/${nextTab}${qs ? `?${qs}` : ''}`, { replace: isCreate });
  }, [isCreate, navigate, queryWithoutInstance, routeTab, workspaceRouteId]);

  /** The mapping tab on one message; with a change still to save there, on the message it is about. */
  const openMapping = (messageId: string) => {
    const qs = new URLSearchParams(queryWithoutInstance());
    if (!mappingDirty) qs.set('message', messageId);
    navigate(`/it/interfaces/${workspaceRouteId}/data-mapping?${qs}`);
  };

  const navigateToInterface = React.useCallback(async (targetId: string | null) => {
    if (!targetId || (mappingDirty && !(await canLeaveMapping()))) return;
    const qs = queryWithoutInstance();
    navigate(`/it/interfaces/${targetId}/${routeTab}${qs ? `?${qs}` : ''}`);
  }, [mappingDirty, canLeaveMapping, navigate, queryWithoutInstance, routeTab]);

  const [titleFocusRequest, setTitleFocusRequest] = React.useState(0);
  // The first field Create names gets the focus: source or target, on Flow.
  const focusField = (key: string) => {
    if (routeTab !== 'flow') handleTabChange('flow');
    focusWhenMounted(() => document.querySelector<HTMLElement>(`[data-creation-field="${key}"] input`));
  };

  // What the interface still needs, in screen order: both applications (the title is checked on
  // its own).
  const missingOf = (state: Partial<InterfaceDetail>) => [
    !state.source_application_id && 'source',
    !state.target_application_id && 'target',
  ].filter((key): key is string => !!key);
  const isComplete = (state: Partial<InterfaceDetail>) => !!String(state.name || '').trim() && missingOf(state).length === 0;
  // The fields Create found missing, marked on their label until each one gets a value.
  const shownState = (current || {}) as Partial<InterfaceDetail>;
  const missingMarks = useMissingMarks({
    recordKey: isCreate ? 'new' : current?.id,
    missingNow: () => missingOf(shownState),
    valueOf: (key) => (key === 'source' ? shownState.source_application_id : shownState.target_application_id) ?? null,
  });

  // A refused creation is not tried again until the draft changes.
  const triedFormRef = React.useRef<Partial<InterfaceDetail> | null>(null);
  React.useEffect(() => {
    if (!isCreate || !canManage || triedFormRef.current === createForm || !isComplete(createForm)) return;
    triedFormRef.current = createForm;
    creation.attempt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage, createForm, isCreate]);
  // The draft written, the page has moved to an interface: the next new interface starts empty. While
  // it is being written, the draft stays as it is: what changed in it since is read from it.
  React.useEffect(() => {
    if (isCreate || creation.writing || !triedFormRef.current) return;
    triedFormRef.current = null;
    createFormRef.current = createInitialForm();
    setCreateForm(createFormRef.current);
  }, [creation.writing, isCreate]);

  // Create marks what is missing and focuses the title or the first field; on a complete draft it
  // creates the interface and opens it. Done on an interface being created marks what the screen sees
  // missing the same way, else ends the creation.
  const handleCreate = () => {
    if (!canManage || creation.cancelling) return;
    const state = isCreate ? createFormRef.current : getCurrentState();
    const missing = missingOf(state);
    missingMarks.mark(missing);
    if (!String(state.name || '').trim()) {
      setCreateTitleError(t('messages.nameRequired'));
      setTitleFocusRequest((n) => n + 1);
      return;
    }
    if (missing.length > 0) {
      focusField(missing[0]);
      return;
    }
    creation.create();
  };

  // The tab reports what it lists once open; until then the detail's own lists count.
  const [tabRelationCount, setTabRelationCount] = React.useState<{ key: string; count: number } | null>(null);
  const relationCount = tabRelationCount?.key === routeEntityKey
    ? tabRelationCount.count
    : (current?.dependencies?.length || 0) + (current?.links?.length || 0) + (current?.attachments?.length || 0);
  const handleRelationCount = React.useCallback((count: number) => {
    setTabRelationCount({ key: routeEntityKey, count });
  }, [routeEntityKey]);

  const tabs: PortfolioDetailWorkspaceTab[] = React.useMemo(() => [
    { key: 'overview', label: t('workspace.interface.tabs.overview') },
    { key: 'flow', label: t('workspace.interface.tabs.flow') },
    { key: 'environments', label: t('workspace.interface.tabs.environments'), disabled: isCreate },
    { key: 'data-mapping', label: t('workspace.interface.tabs.dataMapping'), disabled: isCreate },
    { key: 'relations', label: t('workspace.interface.tabs.relations'), badge: relationCount || undefined, disabled: isCreate },
    { key: RECORD_HISTORY_TAB_KEY, label: t('workspace.interface.tabs.history'), disabled: isCreate },
  ], [isCreate, relationCount, t]);

  const handleTitleSave = React.useCallback((next: string) => {
    const trimmed = next.trim();
    if (!trimmed) return;
    if (isCreate) {
      applyLocalPatch({ name: trimmed }, { markCreateDirty: true });
      return;
    }
    if (trimmed !== dataRef.current?.name) {
      void persistPatch({ name: trimmed });
    }
  }, [applyLocalPatch, isCreate, persistPatch]);

  const actions = (
    <>
      {!isCreate && current && (
        <SendLinkButton
          itemType="interface"
          itemId={current.id}
          itemRef={current.interface_reference || null}
          itemName={current.name || t('workspace.interface.untitled')}
        />
      )}
      {!isCreate && current && (
        <Button
          variant="action"
          startIcon={<HubOutlinedIcon sx={{ fontSize: '14px !important' }} />}
          size="small"
          onClick={() => navigate(`/it/interface-map?focusInterfaceId=${workspaceRouteId}`)}
        >
          {t('workspace.interface.viewInMap')}
        </Button>
      )}
      {!isCreate && !creation.beingCreated && current && canDelete && (
        <RecordDeleteButton
          base="/interfaces"
          id={current.id}
          name={current.name || t('workspace.interface.untitled')}
          deleteFailed="it:messages.deleteInterfaceFailed"
          deleteRelated={{
            lifts: ['INTERFACE_HAS_BINDINGS'],
            label: t('pages.interfaces.alsoDeleteBindings'),
            description: t('pages.interfaces.deleteBindingsDescription'),
            apiKey: 'deleteRelatedBindings',
          }}
          onDeleted={() => { void closeWorkspace(); }}
        />
      )}
      {isCreate || creation.beingCreated ? (
        <CreationActions
          busy={creation.cancelling}
          writing={creation.writing}
          done={!isCreate}
          onCreate={handleCreate}
          onCancel={() => { void (isCreate ? closeWorkspace() : creation.cancelCreation()); }}
        />
      ) : (
        <TextTooltip asChild title={t('common:buttons.close')}>
          <IconButton
            aria-label={t('common:buttons.close')}
            onClick={() => { void closeWorkspace(); }}
            size="small"
          >
            <CloseIcon />
          </IconButton>
        </TextTooltip>
      )}
    </>
  );

  const metadata = !isCreate && current ? (
    <InterfaceMetadataBar
      lifecycle={current.lifecycle || 'active'}
      criticality={current.criticality || ''}
      classificationIncomplete={!!current.classification_incomplete}
      sourceName={current.source_application_name}
      targetName={current.target_application_name}
      sourceApplicationId={current.source_application_id}
      targetApplicationId={current.target_application_id}
      legs={current.legs}
      routeType={current.integration_route_type || 'direct'}
      dataClass={current.data_class || ''}
      containsPii={!!current.contains_pii}
      disabled={!canManage}
      onLifecycleChange={(value) => { void persistPatch({ lifecycle: value }); }}
      onCriticalityChange={(value) => { void persistPatch({ criticality: (value || null) as InterfaceDetail['criticality'] }); }}
      onDataClassChange={(value) => { void persistPatch({ data_class: value }); }}
      onFlowClick={() => handleTabChange('flow')}
    />
  ) : undefined;

  if (!isCreate && !data && notFound) return <RecordNotFound listPath={listPath} />;

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {companyRemoval && (
        <ApplicationCompanyRemovalDialog
          removal={companyRemoval.removal}
          changed={companyRemoval.changed}
          working={companyRemovalWorking}
          onConfirm={() => { void confirmCompanyRemoval(); }}
          onCancel={() => setCompanyRemoval(null)}
        />
      )}
      {!isCreate && (
        <RouteChangeDialog
          command={routeChange}
          onClose={() => setRouteChange(null)}
          onApplied={() => { setRouteChange(null); void load(); }}
        />
      )}
      <PortfolioDetailWorkspaceShell
        notices={(error || (loading && !isCreate && !current)) ? (
          <>
            {!!error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
            {loading && !isCreate && !current && (
              <Typography sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>
                {t('workspace.interface.loading')}
              </Typography>
            )}
          </>
        ) : undefined}
        activeTab={routeTab}
        tabs={tabs}
        onTabChange={handleTabChange}
        onTabClick={rememberTab}
        saveStatus={isCreate ? undefined : saveStatus}
        drawerStorageKey="kanap.interfaces.drawerOpen"
        defaultDrawerOpen={!narrowWorkspace}
        backLabel={t('pages.interfaces.title')}
        onBack={() => { void closeWorkspace(); }}
        itemReference={!isCreate ? current?.interface_reference || null : null}
        onCopyReference={
          !isCreate && current?.interface_reference
            ? () => { void navigator.clipboard?.writeText(current.interface_reference); }
            : undefined
        }
        title={current?.name || ''}
        titleFallback={isCreate ? t('workspace.interface.newTitle') : t('workspace.interface.untitled')}
        canEditTitle={canManage}
        onTitleSave={handleTitleSave}
        // The name left in the title goes to the draft; leaving the page does not write it.
        onTitleBlurDraft={isCreate ? handleTitleSave : undefined}
        onTitleDraftChange={isCreate ? (draft) => { if (draft.trim()) setCreateTitleError(null); } : undefined}
        titleRequiredMessage={(isCreate || creation.beingCreated) && canManage ? t('messages.nameRequired') : undefined}
        titleError={isCreate ? createTitleError : null}
        titleAutoEdit={isCreate && canManage}
        titleOnCancel={isCreate ? () => { void closeWorkspace(); } : undefined}
        // The applications to give first sit on Flow: Tab from the title opens it, the focus follows.
        titleOnTab={isCreate && routeTab !== 'flow' ? () => handleTabChange('flow') : undefined}
        titleFocusRequest={titleFocusRequest}
        isCreate={isCreate}
        // A refusal said in the drawer stays in sight.
        forceDrawerOpen={isCreate || !!refusals.interface_id || !!refusals.pii_description}
        metadata={metadata}
        actions={actions}
        nav={!isCreate && current && nav.total > 0 ? {
          currentIndex: nav.index + 1,
          totalCount: nav.total,
          hasPrev: nav.hasPrev,
          hasNext: nav.hasNext,
          onPrev: () => navigateToInterface(nav.prevId),
          onNext: () => navigateToInterface(nav.nextId),
          previousLabel: t('workspace.interface.previous'),
          nextLabel: t('workspace.interface.next'),
        } : undefined}
        onSaveShortcut={() => {
          void specificationEditorRef.current?.save();
          void mappingEditorRef.current?.save();
        }}
        properties={(
          <InterfacePropertyPanel
            // The same panel from the draft to the interface it creates, another for each interface.
            key={isCreate || creation.beingCreated ? 'draft' : current?.id}
            canManage={canManage}
            data={current}
            isCreate={isCreate}
            refusals={refusals}
            onPatch={persistPatch}
            onReplaceCompanies={persistCompanies}
            onReplaceDataResidency={persistDataResidency}
            onReplaceOwners={persistOwners}
          />
        )}
      >
        {routeTab === 'overview' && (
          <InterfaceOverviewTab
            canManage={canManage}
            data={current}
            isCreate={isCreate}
            specificationEditorRef={specificationEditorRef}
            onPatch={persistPatch}
          />
        )}

        {routeTab === 'flow' && (
          <InterfaceFlowTab
            key={idParam}
            onMapping={link => openMapping(link.messageId)}
            canManage={canManage && !mappingDirty}
            data={current}
            onPatch={persistPatch}
            missingFields={missingMarks.marked}
            onReload={() => { void load(); }}
          />
        )}

        {routeTab === 'environments' && (isCreate ? (
          <Alert severity="info">{t('workspace.interface.environmentsAfterCreate')}</Alert>
        ) : routeMatchesLoadedInterface && interfaceApiId && (
          <InterfaceInstancesTab key={interfaceApiId} interfaceId={interfaceApiId} canManage={canManage && !mappingDirty}
            openInstanceId={searchParams.get('instance')}
            onMapping={openMapping}
            onReload={() => { void load(); }} />
        ))}

        {!isCreate && interfaceApiId && routeMatchesLoadedInterface && (routeTab === 'data-mapping' || mappingDirty) && (
          <Box sx={{ display: routeTab === 'data-mapping' ? 'block' : 'none' }}>
            <InterfaceMappingTab
              key={interfaceApiId}
              active={routeTab === 'data-mapping'}
              messageId={searchParams.get('message')}
              onMessage={messageId => {
                const qs = new URLSearchParams(queryWithoutInstance());
                if (messageId) qs.set('message', messageId);
                else qs.delete('message');
                navigate(`/it/interfaces/${workspaceRouteId}/data-mapping?${qs}`, { replace: true });
              }}
              openRuleId={searchParams.get('rule')} outputId={searchParams.get('mappingOutput')}
              onRuleClose={() => {
                const qs = queryWithoutInstance();
                navigate(`/it/interfaces/${workspaceRouteId}/data-mapping${qs ? '?' + qs : ''}`, { replace: true });
              }}
              ref={mappingEditorRef}
              canManage={canManage}
              interfaceId={interfaceApiId}
              data={current}
              onDirtyChange={setMappingDirty}
            />
            {mappingDirty && (
              <Typography sx={{ mt: 1, fontSize: 11, color: 'kanap.text.tertiary' }}>
                {t('workspace.interface.unsavedMappingHint')}
              </Typography>
            )}
          </Box>
        )}

        {routeTab === 'relations' && !isCreate && current?.id && (
          <InterfaceRelationsTab key={current.id} interfaceId={current.id} onCountChange={handleRelationCount} />
        )}

        {routeTab === RECORD_HISTORY_TAB_KEY && !isCreate && current?.id && (
          <WorkspaceTabBoundary resetKey={routeTab} onRetry={historyTab.retry}>
            <React.Suspense fallback={null}>
              <HistoryTab table="interfaces" recordId={current.id} />
            </React.Suspense>
          </WorkspaceTabBoundary>
        )}
      </PortfolioDetailWorkspaceShell>

    </Box>
  );
}
