import TextTooltip from '../../components/workspace/TextTooltip';
import React from 'react';
import {
  Alert,
  Box,
  Breadcrumbs,
  Button,
  CircularProgress,
  Link as MLink,
  Stack,
  Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import api from '../../api';
import { useKanapDialogs } from '../../components/design';
import ExportButton from '../../components/ExportButton';
import ImportButton from '../../components/ImportButton';
import SendLinkButton from '../../components/workspace/SendLinkButton';
import { importDocument as importMarkdownDocument, type ImportDocumentResult } from '../../api/endpoints/import';
import { useAuth } from '../../auth/AuthContext';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDateTime, formatShortInstantDate } from '../../lib/dateFormat';
import { buildInlineImageUrl, resolveInlineImageTenantSlug } from '../../utils/inlineImageUrls';
import { useTenant } from '../../tenant/TenantContext';
import { useRecentlyViewed } from '../workspace/hooks/useRecentlyViewed';
import { AUTOSAVE_RETRY_DELAYS_MS, autosaveRetryDelayMs, isRetriableAutosaveFailure } from '../../hooks/useAutosave';
import KnowledgeCommentsTab from './components/KnowledgeCommentsTab';
import KnowledgeHistoryTab from './components/KnowledgeHistoryTab';
import KnowledgePropertiesPanel from './components/KnowledgePropertiesPanel';
import KnowledgeRelationsTab from './components/KnowledgeRelationsTab';
import DocumentStatus from './components/DocumentStatus';
import KnowledgeReviewRequestDialog, { type ReviewPeople } from './components/KnowledgeReviewRequestDialog';
import ValidatedBadge from './components/ValidatedBadge';
import { folderPath } from './components/folderTree';
import {
  contributorLabel,
  useKnowledgeContributorOptions,
  useKnowledgeDocumentTypes,
  useKnowledgeFolderTree,
  type ClassificationRow,
  type ContributorAssignments,
  type KnowledgeContributorOption,
  type RelationKey,
  type RelationOption,
} from './components/knowledgeChoices';
import { getApiErrorCode, getApiErrorMessage, getDocumentSaveErrorMessage } from '../../utils/apiErrorMessage';
import { knowledgeFolderName, knowledgeLibraryName } from '../../utils/knowledgeNames';
import { normalizeMarkdownForRichTextEditor } from '../../lib/markdownEditorNormalization';
import { releaseLockKeepalive } from '../../lib/releaseLockKeepalive';
import { MONO_FONT_FAMILY } from '../../config/ThemeContext';
import { classifyKnowledgeLoadError, isKnowledgeDocumentAddress } from './knowledgeLoadError';
import { sameText, useDocumentWrites, workingTextOf, type DocumentRead } from './useDocumentWrites';
import EditableTitle from '../../components/workspace/EditableTitle';
import { useNotify } from '../../components/notify/NotifyProvider';
import { RECORD_HISTORY_TAB_KEY, recordHistoryQueryKey } from '../../components/history/recordHistoryTabKey';
import { CreationActions, CreationPreview, useCreationReturn, useRecordCreation, useTitleCreation } from '../../components/workspace/creation';
import PortfolioDetailWorkspaceShell from '../portfolio/workspace/PortfolioDetailWorkspaceShell';

const MarkdownEditor = React.lazy(() => import('../../components/MarkdownEditor'));

const RELATION_BODY_KEYS: Record<RelationKey, string> = {
  applications: 'application_ids',
  assets: 'asset_ids',
  projects: 'project_ids',
  requests: 'request_ids',
  tasks: 'task_ids',
  incidents: 'incident_ids',
};

const ALL_RELATION_KEYS = Object.keys(RELATION_BODY_KEYS) as RelationKey[];

/**
 * The families a document shows and saves: those it came with. The server leaves out the families
 * whose module the person does not read, and a family that is not shown is never replaced.
 */
function readableRelationKeysOf(relations: unknown): RelationKey[] {
  if (!relations || typeof relations !== 'object') return ALL_RELATION_KEYS;
  return ALL_RELATION_KEYS.filter((key) => Object.prototype.hasOwnProperty.call(relations, key));
}

const EMPTY_RELATIONS: Record<RelationKey, RelationOption[]> = {
  applications: [],
  assets: [],
  projects: [],
  requests: [],
  tasks: [],
  incidents: [],
};

function buildCreateRelationSelections(searchParams: URLSearchParams): Record<RelationKey, RelationOption[]> {
  const relationParamMap: Array<[RelationKey, string]> = [
    ['applications', 'application_id'],
    ['assets', 'asset_id'],
    ['projects', 'project_id'],
    ['requests', 'request_id'],
    ['tasks', 'task_id'],
    ['incidents', 'incident_id'],
  ];

  const next = { ...EMPTY_RELATIONS };
  for (const [key, param] of relationParamMap) {
    const value = String(searchParams.get(param) || '').trim();
    if (!value) continue;
    next[key] = [{ id: value, label: value }];
  }
  return next;
}

const EMPTY_CONTRIBUTOR_ASSIGNMENTS: ContributorAssignments = {
  owner_user_id: null,
  author_user_ids: [],
  reviewer_user_ids: [],
  approver_user_ids: [],
};

type RelationSaveRequest = {
  documentId: string;
  selections: Record<RelationKey, RelationOption[]>;
  version: number;
};
type ClassificationSaveRequest = {
  documentId: string;
  rows: ClassificationRow[];
  version: number;
};
type ContributorSaveRequest = {
  documentId: string;
  assignments: ContributorAssignments;
  version: number;
};

type DocumentLibrary = {
  id: string;
  name: string;
  slug: string;
  is_system: boolean;
  display_order: number;
  can_write?: boolean;
  can_manage?: boolean;
  is_restricted?: boolean;
};

const EMPTY_VERSION_LIST: any[] = [];
const EMPTY_ACTIVITY_LIST: any[] = [];

type EditLockInfo = {
  holder_user_id: string;
  holder_name: string;
  acquired_at?: string | null;
  heartbeat_at?: string | null;
  expires_at: string;
};

/** On the new page, the editor and the properties of the document to come, dimmed (`CreationPreview`). */
function CreationFrame({ dimmed, children }: { dimmed: boolean; children: React.ReactNode }) {
  if (!dimmed) return <>{children}</>;
  return <CreationPreview sx={{ height: '100%' }}>{children}</CreationPreview>;
}

function MarkdownEditorLoadingFallback({ minRows }: { minRows: number }) {
  return (
    <Box
      sx={{
        minHeight: minRows * 24,
        height: '100%',
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
        bgcolor: 'background.paper',
        display: 'grid',
        placeItems: 'center',
      }}
    >
      <CircularProgress size={24} />
    </Box>
  );
}


/** The new document has no library it may be written in: its title says so. */
const NO_DESTINATION_LIBRARY = new Error('No destination library');

export default function KnowledgeWorkspacePage() {
  const { t } = useTranslation(['knowledge', 'common']);
  const locale = useLocale();
  const { profile, hasLevel } = useAuth();
  const { tenantSlug } = useTenant();
  const { addToRecent } = useRecentlyViewed();
  const qc = useQueryClient();
  const notify = useNotify();
  const dialogs = useKanapDialogs();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const inlineImageTenantSlug = resolveInlineImageTenantSlug(tenantSlug, window.location.hostname);
  const isCreate = location.pathname === '/knowledge/new' || location.pathname.startsWith('/knowledge/new/');
  const id = isCreate ? 'new' : String(params.id || '');
  // The document on screen, for a save that answers once another one is shown.
  const shownIdRef = React.useRef(id);
  shownIdRef.current = id;
  React.useEffect(() => {
    shownIdRef.current = id;
    return () => { shownIdRef.current = ''; };
  }, [id]);
  const searchParams = React.useMemo(() => new URLSearchParams(location.search), [location.search]);
  const requestedLibrarySlug = searchParams.get('library') || '';
  const templateDocumentIdParam = searchParams.get('template_document_id') || null;
  const createFolderIdParam = searchParams.get('folder_id') || null;
  const createRelationSelections = React.useMemo(
    () => buildCreateRelationSelections(searchParams),
    [searchParams],
  );

  const [form, setForm] = React.useState<any>({
    title: '',
    summary: '',
    content_markdown: '',
    status: 'draft',
    folder_id: createFolderIdParam,
    document_type_id: null,
    template_document_id: templateDocumentIdParam || null,
    template_document_title: '',
    template_document_type_id: null,
    template_document_type_name: '',
  });
  // The form as it is now: a save that starts as another write answers does not wait for a render.
  const formRef = React.useRef(form);
  const updateForm = React.useCallback((change: (current: any) => any) => {
    formRef.current = change(formRef.current);
    setForm(formRef.current);
  }, []);
  const writes = useDocumentWrites();
  const [dirty, setDirty] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [editMode, setEditMode] = React.useState(isCreate);
  const [lockToken, setLockTokenState] = React.useState<string | null>(null);
  // Mirrors the held token so a release can claim it synchronously: a second
  // release (Done, then the unmount cleanup) finds nothing left to release.
  const lockTokenRef = React.useRef<string | null>(null);
  // Set while an axios release is still in flight. A reload cancels that
  // request; pagehide sends it again with keepalive, then clears this.
  const releaseInFlightTokenRef = React.useRef<string | null>(null);
  const setLockToken = React.useCallback((next: string | null) => {
    lockTokenRef.current = next;
    setLockTokenState(next);
  }, []);
  const [lockExpiresAt, setLockExpiresAt] = React.useState<string | null>(null);
  const [activeLockInfo, setActiveLockInfo] = React.useState<EditLockInfo | null>(null);
  const [commentText, setCommentText] = React.useState('');
  // The note of a review decision: kept here, so closing the panel loses nothing of it.
  const [decisionNote, setDecisionNote] = React.useState('');
  const [activeTab, setActiveTab] = React.useState('document');
  const [relationSelections, setRelationSelections] = React.useState<Record<RelationKey, RelationOption[]>>(
    () => (isCreate ? createRelationSelections : EMPTY_RELATIONS),
  );
  const [readableRelationKeys, setReadableRelationKeys] = React.useState<RelationKey[]>(ALL_RELATION_KEYS);
  const readableRelationKeysRef = React.useRef<RelationKey[]>(ALL_RELATION_KEYS);
  const [classificationRows, setClassificationRows] = React.useState<ClassificationRow[]>([]);
  const [relationsError, setRelationsError] = React.useState<string | null>(null);
  const [relationsDirty, setRelationsDirty] = React.useState(false);
  const [classificationError, setClassificationError] = React.useState<string | null>(null);
  const [classificationsDirty, setClassificationsDirty] = React.useState(false);
  const [contributorAssignments, setContributorAssignments] = React.useState<ContributorAssignments>(EMPTY_CONTRIBUTOR_ASSIGNMENTS);
  const [contributorsDirty, setContributorsDirty] = React.useState(false);
  const [contributorsError, setContributorsError] = React.useState<string | null>(null);
  // Nothing is typed: what is pending is being saved, for Done or for a write that replaces the text.
  const [textHeld, setTextHeld] = React.useState(false);
  const [reviewDialogOpen, setReviewDialogOpen] = React.useState(false);
  const [reviewRefusal, setReviewRefusal] = React.useState<string | null>(null);
  const canManageDocumentGlobal = hasLevel('knowledge', 'member');
  const [contentFocusNonce, setContentFocusNonce] = React.useState(0);
  const [contentResetNonce, setContentResetNonce] = React.useState(0);
  const [contentHasText, setContentHasText] = React.useState(false);
  const [editorRows, setEditorRows] = React.useState(30);
  const contentDraftRef = React.useRef('');
  const hydratedDocumentIdRef = React.useRef<string | null>(null);
  const hasLocalWorkspaceChangesRef = React.useRef(false);
  const trackedRecentDocumentIdRef = React.useRef<string | null>(null);
  // The form's modifications, counted, and the count the last save carried: what is typed while a
  // save is on its way is still to be saved once it answers.
  const formVersionRef = React.useRef(0);
  const savedFormVersionRef = React.useRef(0);
  const relationsSaveVersionRef = React.useRef(0);
  const classificationsSaveVersionRef = React.useRef(0);
  const contributorsSaveVersionRef = React.useRef(0);
  const relationsAutosaveAttemptedVersionRef = React.useRef(0);
  const classificationsAutosaveAttemptedVersionRef = React.useRef(0);
  const contributorsAutosaveAttemptedVersionRef = React.useRef(0);

  hasLocalWorkspaceChangesRef.current = dirty || relationsDirty || classificationsDirty || contributorsDirty;

  React.useEffect(() => {
    if (!isCreate) return;
    setRelationSelections(createRelationSelections);
    setRelationsDirty(false);
  }, [createRelationSelections, isCreate]);

  React.useEffect(() => {
    if (!isCreate) return;
    updateForm((prev: any) => (
      prev.folder_id === createFolderIdParam ? prev : { ...prev, folder_id: createFolderIdParam }
    ));
  }, [createFolderIdParam, isCreate]);

  const updateEditorRows = React.useCallback((height: number) => {
    // Another tab is shown: the hidden editor keeps the height it had.
    if (!height) return;
    const safeHeight = Math.max(240, Math.floor(height));
    const chromeHeight = 52; // editor border + toolbar chrome
    const contentHeight = Math.max(160, safeHeight - chromeHeight);
    const nextRows = Math.max(8, Math.floor((contentHeight + 24) / 24));
    setEditorRows((prev) => (prev === nextRows ? prev : nextRows));
  }, []);

  // Callback ref: re-attaches ResizeObserver whenever the host element
  // mounts (e.g. after the loading-spinner early-return unmounts it).
  const roRef = React.useRef<ResizeObserver | null>(null);
  const resizeListenerRef = React.useRef<(() => void) | null>(null);
  const editorHostRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      // Cleanup previous observer / listener
      if (roRef.current) { roRef.current.disconnect(); roRef.current = null; }
      if (resizeListenerRef.current) {
        window.removeEventListener('resize', resizeListenerRef.current);
        resizeListenerRef.current = null;
      }

      if (!node) return;

      // Measure immediately
      updateEditorRows(node.getBoundingClientRect().height);

      // Window resize listener
      const onResize = () => updateEditorRows(node.getBoundingClientRect().height);
      window.addEventListener('resize', onResize);
      resizeListenerRef.current = onResize;

      // ResizeObserver
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver((entries) => {
          const entry = entries[0];
          if (entry) updateEditorRows(entry.contentRect.height);
        });
        ro.observe(node);
        roRef.current = ro;
      }
    },
    [updateEditorRows],
  );

  // Fetch template document content when creating from a template
  const { data: templateDoc, status: templateStatus } = useQuery({
    queryKey: ['knowledge', templateDocumentIdParam],
    queryFn: async () => (await api.get(`/knowledge/${templateDocumentIdParam}`)).data,
    enabled: isCreate && !!templateDocumentIdParam,
  });

  React.useEffect(() => {
    if (!isCreate || !templateDoc) return;
    let nextTemplateContent: string | null = null;
    updateForm((prev: any) => {
      const next = { ...prev };
      if (!prev.content_markdown) {
        next.content_markdown = templateDoc.content_markdown || '';
        nextTemplateContent = next.content_markdown;
      }
      next.template_document_id = templateDoc.id || templateDocumentIdParam || null;
      next.template_document_title = templateDoc.title || '';
      next.template_document_type_id = templateDoc.template_document_type_id || templateDoc.document_type_id || null;
      next.template_document_type_name = templateDoc.template_document_type_name || templateDoc.document_type_name || '';
      next.document_type_id = templateDoc.document_type_id || next.document_type_id || null;
      return next;
    });
    if (nextTemplateContent != null) {
      contentDraftRef.current = nextTemplateContent;
      setContentHasText(!!String(nextTemplateContent || '').trim());
    }
  }, [isCreate, templateDoc, templateDocumentIdParam]);

  // Data queries
  const { data: doc, isLoading, error: documentLoadError, refetch } = useQuery({
    queryKey: ['knowledge', id],
    queryFn: async () => (await api.get(`/knowledge/${id}`)).data,
    enabled: !isCreate,
    // A 400, 404 or 403 is a final answer: retrying only delays the "not found" screen.
    retry: (failureCount, err) => classifyKnowledgeLoadError(err) === 'failure' && failureCount < 2,
  });
  const documentLoadErrorKind = isCreate ? null : classifyKnowledgeLoadError(documentLoadError);
  const documentAccessDenied = documentLoadErrorKind === 'access';

  // A document the viewer may not read must leave no trace on screen or in the
  // cache: its detail, versions and activities are dropped when the workspace
  // is left (the back action below, or any route change).
  const dropCachedDocument = React.useCallback((documentId: string) => {
    qc.removeQueries({ queryKey: ['knowledge', documentId] });
    qc.removeQueries({ queryKey: ['knowledge-versions', documentId] });
    qc.removeQueries({ queryKey: ['knowledge-activities', documentId] });
  }, [qc]);
  // Which document was refused, not "is the current one refused": the cleanup
  // below runs after the next document has already rendered, so reading a
  // render-time value there would drop the wrong id (leaving DOC-9's cache
  // behind and evicting DOC-3's instead).
  const deniedDocumentIdRef = React.useRef<string | null>(null);
  if (documentAccessDenied) deniedDocumentIdRef.current = id;
  const dropCachedDocumentRef = React.useRef(dropCachedDocument);
  dropCachedDocumentRef.current = dropCachedDocument;
  React.useEffect(() => {
    const leavingId = id;
    return () => {
      if (deniedDocumentIdRef.current !== leavingId) return;
      deniedDocumentIdRef.current = null;
      dropCachedDocumentRef.current(leavingId);
    };
  }, [id]);

  // Another document in the same page (a link to a template): what was being written for the one
  // left stays with it. A document just created keeps what its creation set.
  React.useEffect(() => {
    if (isCreate) return undefined;
    return () => {
      setActiveTab('document');
      setReviewDialogOpen(false);
      setCommentText('');
      setEditMode(false);
      setError(null);
    };
  }, [id, isCreate]);

  React.useEffect(() => {
    setDecisionNote('');
  }, [doc?.workflow?.id]);

  React.useEffect(() => {
    if (isCreate || !doc?.id) return;
    if (trackedRecentDocumentIdRef.current === doc.id) return;
    trackedRecentDocumentIdRef.current = doc.id;
    const itemNumber = doc?.item_number ? `DOC-${doc.item_number}` : undefined;
    const title = String(doc?.title || '').trim();
    addToRecent('document', doc.id, title || itemNumber || t('shared.document'), itemNumber);
  }, [addToRecent, doc?.id, doc?.item_number, doc?.title, isCreate, t]);

  // `/knowledge/documents` is neither an id nor a DOC-N reference. Versions and
  // activities use that same segment, so they are not requested.
  const documentAddress = isKnowledgeDocumentAddress(id);

  const { data: versions } = useQuery({
    queryKey: ['knowledge-versions', id],
    queryFn: async () => (await api.get(`/knowledge/${id}/versions`)).data,
    enabled: !isCreate && documentAddress,
  });

  const { data: activities } = useQuery({
    queryKey: ['knowledge-activities', id],
    queryFn: async () => (await api.get(`/knowledge/${id}/activities`)).data,
    enabled: !isCreate && documentAddress,
  });

  const { data: libraries = [], status: librariesStatus } = useQuery({
    queryKey: ['knowledge-libraries'],
    queryFn: async () => (await api.get('/knowledge-libraries')).data as DocumentLibrary[],
  });

  // A new document takes the default type; the choices themselves are the properties panel's.
  const { data: documentTypes = [], status: documentTypesStatus } = useKnowledgeDocumentTypes(isCreate);

  const activeCreateLibrary = React.useMemo(() => {
    if (!libraries.length) return null;
    if (requestedLibrarySlug) {
      const requested = libraries.find((row) => row.slug === requestedLibrarySlug);
      if (requested) return requested;
    }
    return libraries.find((row) => !row.is_system) || libraries[0];
  }, [libraries, requestedLibrarySlug]);

  const defaultDocumentTypeId = React.useMemo(
    () => documentTypes.find((row) => row.is_default)?.id || null,
    [documentTypes],
  );

  React.useEffect(() => {
    if (!isCreate || !defaultDocumentTypeId) return;
    updateForm((prev: any) => {
      if (prev.document_type_id) return prev;
      return { ...prev, document_type_id: defaultDocumentTypeId };
    });
  }, [defaultDocumentTypeId, isCreate]);

  React.useEffect(() => {
    if (!isCreate || !activeCreateLibrary?.slug) return;
    if (requestedLibrarySlug === activeCreateLibrary.slug) return;
    const sp = new URLSearchParams(location.search);
    sp.set('library', activeCreateLibrary.slug);
    const qs = sp.toString();
    navigate({ pathname: location.pathname, search: qs ? `?${qs}` : '' }, { replace: true });
  }, [isCreate, activeCreateLibrary?.slug, requestedLibrarySlug, location.pathname, location.search, navigate]);

  const workspaceLibraryId = React.useMemo(
    () => (isCreate ? activeCreateLibrary?.id || null : (doc?.library_id || null)),
    [isCreate, activeCreateLibrary?.id, doc?.library_id],
  );

  const workspaceLibrarySlug = React.useMemo(
    () => (isCreate ? activeCreateLibrary?.slug || null : (doc?.library_slug || null)),
    [isCreate, activeCreateLibrary?.slug, doc?.library_slug],
  );

  // The folders of the breadcrumb. The panel reads the same tree for its choice.
  const { data: folderTree } = useKnowledgeFolderTree(workspaceLibraryId, !!form.folder_id);
  // What the open properties panel has read: the names of the people a save puts on the document.
  // The History tab reads them for the authors of the automatic versions.
  const contributorOptions = useKnowledgeContributorOptions(
    activeTab === RECORD_HISTORY_TAB_KEY && !!versions?.some((version: any) => version.version_number == null),
  );

  const parseLockInfo = React.useCallback((raw: any): EditLockInfo | null => {
    if (!raw || typeof raw !== 'object') return null;
    const holderUserId = String(raw.holder_user_id || '').trim();
    const expiresAt = String(raw.expires_at || '').trim();
    if (!holderUserId || !expiresAt) return null;
    return {
      holder_user_id: holderUserId,
      holder_name: String(raw.holder_name || holderUserId).trim() || holderUserId,
      acquired_at: raw.acquired_at ? String(raw.acquired_at) : null,
      heartbeat_at: raw.heartbeat_at ? String(raw.heartbeat_at) : null,
      expires_at: expiresAt,
    };
  }, []);

  const parseLockInfoFromError = React.useCallback(
    (e: any) => parseLockInfo(e?.response?.data?.lock),
    [parseLockInfo],
  );

  const applyDocumentState = React.useCallback((nextDoc: any) => {
    if (!nextDoc) return;
    const incomingRelations = nextDoc.relations || {};
    const mapRelation = (item: any) => ({
      id: item?.id || item,
      label: item?.label || item?.name || item?.title || item?.id || item,
    });
    const incomingContributors = Array.isArray(nextDoc.contributors) ? nextDoc.contributors : [];
    const nextRelations: Record<RelationKey, RelationOption[]> = {
      applications: (incomingRelations.applications || []).map(mapRelation),
      assets: (incomingRelations.assets || []).map(mapRelation),
      projects: (incomingRelations.projects || []).map(mapRelation),
      requests: (incomingRelations.requests || []).map(mapRelation),
      tasks: (incomingRelations.tasks || []).map(mapRelation),
      incidents: (incomingRelations.incidents || []).map(mapRelation),
    };

    const nextClassifications: ClassificationRow[] = Array.isArray(nextDoc.classifications)
      ? nextDoc.classifications
          .map((row: any) => ({
            category_id: String(row?.category_id || ''),
            stream_id: row?.stream_id ? String(row.stream_id) : null,
          }))
          .filter((row: ClassificationRow) => !!row.category_id)
      : [];
    const ownerContributor = incomingContributors.find((row: any) => row?.role === 'owner' && row?.is_primary)
      || incomingContributors.find((row: any) => row?.role === 'owner')
      || incomingContributors[0]
      || null;
    const nextContributorAssignments: ContributorAssignments = {
      owner_user_id: ownerContributor?.user_id ? String(ownerContributor.user_id) : null,
      author_user_ids: Array.from(new Set(incomingContributors
        .filter((row: any) => row?.role === 'author' && row?.user_id)
        .map((row: any) => String(row.user_id)))),
      reviewer_user_ids: Array.from(new Set(incomingContributors
        .filter((row: any) => row?.role === 'reviewer' && row?.user_id)
        .map((row: any) => String(row.user_id)))),
      approver_user_ids: Array.from(new Set(incomingContributors
        .filter((row: any) => row?.role === 'validator' && row?.user_id)
        .map((row: any) => String(row.user_id)))),
    };

    writes.noteRead(id, nextDoc);
    const text = workingTextOf(nextDoc);
    contentDraftRef.current = text.content_markdown;
    setContentHasText(!!text.content_markdown.trim());

    updateForm(() => ({
      ...text,
      status: nextDoc.status || 'draft',
      folder_id: nextDoc.folder_id || null,
      document_type_id: nextDoc.document_type_id || null,
      template_document_id: nextDoc.template_document_id || null,
      template_document_title: nextDoc.template_document_title || '',
      template_document_type_id: nextDoc.template_document_type_id || null,
      template_document_type_name: nextDoc.template_document_type_name || '',
      relations: incomingRelations,
      contributors: incomingContributors,
      classifications: nextDoc.classifications || [],
    }));
    setRelationSelections(nextRelations);
    const readableKeys = readableRelationKeysOf(nextDoc.relations);
    readableRelationKeysRef.current = readableKeys;
    setReadableRelationKeys(readableKeys);
    setRelationsDirty(false);
    setClassificationRows(nextClassifications);
    setClassificationsDirty(false);
    setContributorAssignments(nextContributorAssignments);
    setContributorsDirty(false);
    savedFormVersionRef.current = formVersionRef.current;
    setDirty(false);
  }, [id, updateForm, writes]);

  const updateDocumentCache = React.useCallback((updater: (current: any) => any, documentId = id) => {
    if (isCreate) return;
    qc.setQueryData(['knowledge', documentId], (current: any) => {
      if (!current) return current;
      return updater(current);
    });
  }, [id, isCreate, qc]);

  /** A document was written: its versions, activities and history are read again where they show. */
  const refreshTrails = React.useCallback((documentId: string) => Promise.all([
    qc.invalidateQueries({ queryKey: ['knowledge-versions', documentId] }),
    qc.invalidateQueries({ queryKey: ['knowledge-activities', documentId] }),
    qc.invalidateQueries({ queryKey: recordHistoryQueryKey('documents', String(qc.getQueryData<any>(['knowledge', documentId])?.id)) }),
  ]), [qc]);

  /** What a write answered takes the place of the document read, and of a reading still on its way. */
  const takeAnswer = React.useCallback(async (documentId: string, data: any) => {
    await qc.cancelQueries({ queryKey: ['knowledge', documentId], exact: true });
    updateDocumentCache((current) => data || current, documentId);
    await refreshTrails(documentId);
  }, [qc, refreshTrails, updateDocumentCache]);

  const buildRelationPayload = React.useCallback(
    (selections: Record<RelationKey, RelationOption[]>) => ({
      applications: Array.from(new Set((selections.applications || []).map((option) => option.id).filter(Boolean))),
      assets: Array.from(new Set((selections.assets || []).map((option) => option.id).filter(Boolean))),
      projects: Array.from(new Set((selections.projects || []).map((option) => option.id).filter(Boolean))),
      requests: Array.from(new Set((selections.requests || []).map((option) => option.id).filter(Boolean))),
      tasks: Array.from(new Set((selections.tasks || []).map((option) => option.id).filter(Boolean))),
      incidents: Array.from(new Set((selections.incidents || []).map((option) => option.id).filter(Boolean))),
    }),
    [],
  );

  const buildRelationCacheValue = React.useCallback(
    (selections: Record<RelationKey, RelationOption[]>) => ({
      applications: (selections.applications || []).map((option) => ({ id: option.id, name: option.label || option.id })),
      assets: (selections.assets || []).map((option) => ({ id: option.id, name: option.label || option.id })),
      projects: (selections.projects || []).map((option) => ({ id: option.id, name: option.label || option.id })),
      requests: (selections.requests || []).map((option) => ({ id: option.id, name: option.label || option.id })),
      tasks: (selections.tasks || []).map((option) => ({ id: option.id, name: option.label || option.id })),
      incidents: (selections.incidents || []).map((option) => ({ id: option.id, name: option.label || option.id })),
    }),
    [],
  );

  const cloneRelationSelections = React.useCallback((selections: Record<RelationKey, RelationOption[]>) => ({
    applications: [...(selections.applications || [])],
    assets: [...(selections.assets || [])],
    projects: [...(selections.projects || [])],
    requests: [...(selections.requests || [])],
    tasks: [...(selections.tasks || [])],
    incidents: [...(selections.incidents || [])],
  }), []);

  const cloneContributorAssignments = React.useCallback((assignments: ContributorAssignments): ContributorAssignments => ({
    owner_user_id: assignments.owner_user_id,
    author_user_ids: [...assignments.author_user_ids],
    reviewer_user_ids: [...assignments.reviewer_user_ids],
    approver_user_ids: [...assignments.approver_user_ids],
  }), []);

  const buildContributorCacheValue = React.useCallback((assignments: ContributorAssignments) => {
    const contributorById = new Map<string, KnowledgeContributorOption>();
    for (const option of contributorOptions) contributorById.set(option.id, option);

    const toCacheRow = (userId: string, role: 'owner' | 'author' | 'reviewer' | 'validator', isPrimary: boolean) => {
      const option = contributorById.get(userId);
      const firstName = String(option?.first_name || '').trim();
      const lastName = String(option?.last_name || '').trim();
      const fullName = [firstName, lastName].filter(Boolean).join(' ');
      return {
        user_id: userId,
        role,
        is_primary: isPrimary,
        user_name: fullName || option?.label || option?.email || userId,
        email: option?.email || null,
      };
    };

    const ownerUserId = assignments.owner_user_id || profile?.id || null;
    return [
      ...(ownerUserId ? [toCacheRow(ownerUserId, 'owner', true)] : []),
      ...Array.from(new Set(assignments.author_user_ids.filter(Boolean)))
        .map((userId) => toCacheRow(userId, 'author', false)),
      ...Array.from(new Set(assignments.reviewer_user_ids.filter(Boolean)))
        .map((userId) => toCacheRow(userId, 'reviewer', false)),
      ...Array.from(new Set(assignments.approver_user_ids.filter(Boolean)))
        .map((userId) => toCacheRow(userId, 'validator', false)),
    ];
  }, [contributorOptions, profile?.id]);

  // Sync doc data to form state
  React.useEffect(() => {
    if (!doc || isCreate) return;
    const nextDocId = String(doc.id || id);
    if (hydratedDocumentIdRef.current !== nextDocId) {
      hydratedDocumentIdRef.current = nextDocId;
      applyDocumentState(doc);
      return;
    }
    if (!hasLocalWorkspaceChangesRef.current && formVersionRef.current === savedFormVersionRef.current) {
      applyDocumentState(doc);
    }
  }, [applyDocumentState, doc, id, isCreate]);

  // Replace UUID in URL with item_ref
  React.useEffect(() => {
    if (isCreate) return;
    if (!doc?.item_number) return;
    const isUuid = /^[0-9a-f]{8}-/i.test(id);
    if (!isUuid) return;
    const search = location.search || '';
    const next = `/knowledge/DOC-${doc.item_number}${search}`;
    window.history.replaceState(null, '', next);
  }, [doc?.item_number, id, isCreate, location.search]);

  // Lock management
  const acquireLock = React.useCallback(async () => {
    if (isCreate || lockToken) return;
    const res = await api.post(`/knowledge/${id}/locks`);
    if (shownIdRef.current !== id) {
      // The person left meanwhile: nobody writes under this lock.
      await api.delete(`/knowledge/${id}/locks`, { headers: { 'X-Lock-Token': res.data?.lock_token } }).catch(() => undefined);
      return;
    }
    setLockToken(res.data?.lock_token || null);
    setLockExpiresAt(res.data?.expires_at || null);
    setActiveLockInfo(null);
    // The holder the document was read with is gone, or this lock would have been refused.
    updateDocumentCache((current) => (current.edit_lock ? { ...current, edit_lock: null } : current));
  }, [id, isCreate, lockToken, setLockToken, updateDocumentCache]);

  const releaseLock = React.useCallback(async () => {
    // Claim the token first: a second caller (the unmount cleanup after Done)
    // finds nothing left to release.
    const heldToken = lockTokenRef.current;
    if (isCreate || !heldToken) return;
    lockTokenRef.current = null;
    releaseInFlightTokenRef.current = heldToken;
    try {
      await api.delete(`/knowledge/${id}/locks`, {
        headers: { 'X-Lock-Token': heldToken },
      });
    } catch { /* best effort */ } finally {
      if (releaseInFlightTokenRef.current === heldToken) {
        releaseInFlightTokenRef.current = null;
      }
    }
    setLockToken(null);
    setLockExpiresAt(null);
  }, [id, isCreate, setLockToken]);

  React.useEffect(() => {
    if (isCreate || lockToken) {
      setActiveLockInfo(null);
      return;
    }
    setActiveLockInfo(parseLockInfo(doc?.edit_lock));
  }, [doc?.edit_lock, isCreate, lockToken, parseLockInfo]);

  // The lock is gone: the page is read again, what was not saved kept on it. It names the holder
  // when the server does (the notice reads the lock of the document), else says the lock expired.
  const leaveLostLock = React.useCallback((e: any) => {
    // A save tried again without a lock names nobody: another holder already known stays.
    const known = parseLockInfo(qc.getQueryData<any>(['knowledge', id])?.edit_lock);
    const holder = parseLockInfoFromError(e) ?? (known?.holder_user_id !== profile?.id ? known : null);
    setEditMode(false);
    setLockToken(null);
    setLockExpiresAt(null);
    if (holder) updateDocumentCache((current) => ({ ...current, edit_lock: holder }));
    setError(holder ? null : t('workspace.messages.lockExpired'));
  }, [id, parseLockInfo, parseLockInfoFromError, profile?.id, qc, setLockToken, t, updateDocumentCache]);

  // Lock heartbeat
  React.useEffect(() => {
    if (!editMode || isCreate || !lockToken) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await api.post(`/knowledge/${id}/locks/heartbeat`, null, {
          headers: { 'X-Lock-Token': lockToken },
        });
        setLockExpiresAt(res.data?.expires_at || null);
      } catch (e: any) {
        leaveLostLock(e);
      }
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [editMode, id, isCreate, leaveLostLock, lockToken]);

  // Release lock on unmount
  React.useEffect(() => {
    return () => { void releaseLock(); };
  }, [releaseLock]);

  // A reload or a closed tab discards the page without unmounting, so the
  // axios release above never leaves the browser and the lock stays until it
  // expires. pagehide still runs: fetch keepalive delivers the same DELETE,
  // lock header included, after the document is gone. A release already in
  // flight is sent again, because that axios call is cancelled with the page.
  React.useEffect(() => {
    if (isCreate || !id) return;
    const onPageHide = () => {
      const heldToken = lockTokenRef.current ?? releaseInFlightTokenRef.current;
      if (!heldToken) return;
      lockTokenRef.current = null;
      releaseInFlightTokenRef.current = null;
      releaseLockKeepalive(`/knowledge/${id}/locks`, heldToken);
      setLockToken(null);
      setLockExpiresAt(null);
      setEditMode(false);
    };
    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, [id, isCreate, setLockToken]);

  // Autosaves refused in a row by a busy server or left without an answer, and when the next
  // one may go (the server's Retry-After, growing waits).
  const transientAutosaveFailuresRef = React.useRef(0);
  const autosaveRetryNotBeforeRef = React.useRef(0);
  // The form of the last save sent, and a form refused for good: the autosave waits for a new
  // modification instead of sending it again.
  const sentFormRef = React.useRef<any>(null);
  const refusedFormRef = React.useRef<any>(null);

  // Save mutation
  const saveMutation = useMutation({
    // The document the save is for: `id` is the one on screen when the answer comes.
    onMutate: () => id,
    mutationFn: (mode: 'manual' | 'autosave') => {
      const sent = formRef.current;
      sentFormRef.current = sent;
      const version = formVersionRef.current;
      const text = {
        title: sent.title,
        summary: sent.summary,
        content_markdown: normalizeMarkdownForRichTextEditor(contentDraftRef.current),
      };
      const read = writes.lastRead(id);
      const payload = {
        // Only what the person changed: the text of a published document sent again as it was could
        // open a draft, and its status take back a publication on its way.
        ...(sameText(text, read.text) ? {} : text),
        ...(sent.status === read.status ? {} : { status: sent.status }),
        folder_id: sent.folder_id || null,
        document_type_id: sent.document_type_id || null,
        template_document_id: sent.template_document_id || null,
        save_mode: mode,
      };
      return writes.write(id, async ({ revision, draft_revision }) => {
        const res = await api.patch(`/knowledge/${id}`, { ...payload, revision, draft_revision }, {
          headers: lockToken ? { 'X-Lock-Token': lockToken } : undefined,
        });
        savedFormVersionRef.current = Math.max(savedFormVersionRef.current, version);
        return res;
      }).then((data) => ({ data, version }));
    },
    onSuccess: async (result, _mode, documentId) => {
      if (documentId === shownIdRef.current) {
        transientAutosaveFailuresRef.current = 0;
        autosaveRetryNotBeforeRef.current = 0;
        refusedFormRef.current = null;
        setError(null);
        // Modified since it was sent: the form keeps what it has, still to be saved.
        if (result.version === formVersionRef.current) {
          setDirty(false);
          const { content_markdown } = workingTextOf(result.data);
          contentDraftRef.current = content_markdown;
          setContentHasText(!!content_markdown.trim());
          updateForm((prev: any) => ({ ...prev, content_markdown }));
        }
      }
      await takeAnswer(documentId, result.data);
    },
    onError: (e: any, mode: 'manual' | 'autosave', documentId) => {
      if (documentId !== shownIdRef.current) return;
      const status = Number(e?.response?.status || 0);
      if (!isRetriableAutosaveFailure(e)) {
        // Refused for its content (too large, too complex, ...) or otherwise for good: sending
        // the same document again would fail the same way. The autosave waits for a new modification.
        refusedFormRef.current = sentFormRef.current;
      } else if (mode === 'autosave') {
        // A busy server or no answer: sent again a few times, then it waits for a new modification.
        transientAutosaveFailuresRef.current += 1;
        const attempt = transientAutosaveFailuresRef.current;
        if (attempt <= AUTOSAVE_RETRY_DELAYS_MS.length) {
          autosaveRetryNotBeforeRef.current = Date.now() + autosaveRetryDelayMs(e, attempt);
        } else {
          refusedFormRef.current = sentFormRef.current;
        }
      }
      if (status === 423 || status === 410) {
        leaveLostLock(e);
        return;
      }
      setError(getDocumentSaveErrorMessage(e, t, t('workspace.messages.saveFailed')));
    },
  });

  // Autosave
  React.useEffect(() => {
    if (!editMode || !dirty || isCreate || textHeld) return;
    if (!lockToken || saveMutation.isPending) return;
    if (refusedFormRef.current !== null) {
      // The document was refused: nothing is sent until it changes.
      if (form === refusedFormRef.current) return;
      // A new modification: saved again, with fresh retries.
      refusedFormRef.current = null;
      transientAutosaveFailuresRef.current = 0;
      autosaveRetryNotBeforeRef.current = 0;
    }
    const delayMs = Math.max(1800, autosaveRetryNotBeforeRef.current - Date.now());
    const timer = window.setTimeout(() => {
      void saveMutation.mutate('autosave');
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [
    dirty,
    editMode,
    form,
    form.content_markdown,
    form.document_type_id,
    form.folder_id,
    form.status,
    form.summary,
    form.template_document_id,
    form.title,
    isCreate,
    lockToken,
    saveMutation,
    textHeld,
  ]);

  // Comment mutation
  const commentMutation = useMutation({
    mutationFn: async () => {
      await api.post(`/knowledge/${id}/activities`, {
        type: 'comment',
        content: commentText,
      });
    },
    onSuccess: async () => {
      setCommentText('');
      await qc.invalidateQueries({ queryKey: ['knowledge-activities', id] });
    },
  });

  // The other writes of the document's text: its publication, a version restored, the draft dropped.
  const documentWrite = useMutation({
    onMutate: () => id,
    mutationFn: ({ send }: { send: (read: DocumentRead) => Promise<{ data: any }>; failure: string }) => writes.write(id, send),
    onSuccess: async (data, _request, documentId) => {
      if (documentId === shownIdRef.current) setError(null);
      await takeAnswer(documentId, data);
    },
    onError: (e: any, { failure }, documentId) => {
      if (documentId !== shownIdRef.current) return;
      const status = Number(e?.response?.status || 0);
      if (status === 423 || status === 410) {
        leaveLostLock(e);
        return;
      }
      setError(getDocumentSaveErrorMessage(e, t, failure));
    },
  });

  const uploadInlineImage = React.useCallback(async (file: File): Promise<string> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await api.post<{ id: string }>(`/knowledge/${id}/attachments/inline`, formData);
    return buildInlineImageUrl(`/knowledge/inline/${inlineImageTenantSlug}/${res.data.id}`);
  }, [id, inlineImageTenantSlug]);

  const importInlineImageUrl = React.useCallback(async (sourceUrl: string): Promise<string> => {
    const res = await api.post<{ id: string }>(`/knowledge/${id}/attachments/inline/import`, {
      source_url: sourceUrl,
    });
    return buildInlineImageUrl(`/knowledge/inline/${inlineImageTenantSlug}/${res.data.id}`);
  }, [id, inlineImageTenantSlug]);

  // Edit mode transitions
  const startEdit = React.useCallback(async (opts?: { silentConflict?: boolean }) => {
    // The document as last read: the caller may have read it again since this render.
    const latest = qc.getQueryData<any>(['knowledge', id]);
    try {
      setError(null);
      // A text kept from a lost lock is saved again, refused before or not.
      refusedFormRef.current = null;
      await acquireLock();
      // Read again under the lock: another person may have written since. A text kept from a lost
      // lock stays, with the revisions it was written on.
      const fresh = await api.get(`/knowledge/${id}`).then((res) => res.data).catch(async (e: any) => {
        await releaseLock();
        throw e;
      });
      await qc.cancelQueries({ queryKey: ['knowledge', id], exact: true });
      if (shownIdRef.current !== id) return;
      updateDocumentCache(() => ({ ...fresh, edit_lock: null }));
      if (!hasLocalWorkspaceChangesRef.current) applyDocumentState(fresh);
      setActiveLockInfo(null);
      setEditMode(true);
    } catch (e: any) {
      const status = Number(e?.response?.status || 0);
      const lockInfo = parseLockInfoFromError(e) || parseLockInfo(latest?.edit_lock);
      if (status === 423 && lockInfo) {
        setEditMode(false);
        setActiveLockInfo(lockInfo);
        if (!opts?.silentConflict) setError(null);
        return;
      }
      if (!opts?.silentConflict) {
        setError(getApiErrorMessage(e, t, t('workspace.messages.acquireLockFailed')));
      }
    }
  }, [acquireLock, applyDocumentState, id, parseLockInfo, parseLockInfoFromError, qc, releaseLock, t, updateDocumentCache]);

  // Derived data
  const ownerContributor = React.useMemo(() => {
    const contributors = Array.isArray(doc?.contributors) ? doc.contributors : [];
    return contributors.find((row: any) => row?.role === 'owner' && row?.is_primary)
      || contributors.find((row: any) => row?.role === 'owner')
      || null;
  }, [doc?.contributors]);

  const ownerLabel = React.useMemo(() => {
    const option = contributorOptions.find((row) => row.id === contributorAssignments.owner_user_id);
    return option
      ? contributorLabel(option)
      : String(ownerContributor?.user_name || ownerContributor?.email || '').trim();
  }, [contributorAssignments.owner_user_id, contributorOptions, ownerContributor]);

  const activeEditorDocumentId = React.useMemo(
    () => (!isCreate && doc ? String(doc.id || id) : id),
    [doc, id, isCreate],
  );

  // Read at each render: the document is taken in by an effect, which only a ref tells.
  const isPendingCurrentDocumentHydration = !isCreate && !!doc && hydratedDocumentIdRef.current !== activeEditorDocumentId;

  const displayTitle = isPendingCurrentDocumentHydration
    ? workingTextOf(doc).title
    : String(form.title || '');

  const displayContentMarkdown = isPendingCurrentDocumentHydration
    ? workingTextOf(doc).content_markdown
    : String(form.content_markdown || '');

  const propertiesForm = React.useMemo(
    () => ({
      summary: form.summary,
      status: form.status,
      folder_id: form.folder_id,
      document_type_id: form.document_type_id,
      template_document_id: form.template_document_id,
      template_document_title: form.template_document_title,
    }),
    [
      form.document_type_id,
      form.folder_id,
      form.status,
      form.summary,
      form.template_document_id,
      form.template_document_title,
    ],
  );

  const versionList: any[] = versions || EMPTY_VERSION_LIST;
  // Without the automatic ones, which only the History tab lists.
  const numberedVersions = React.useMemo(() => versionList.filter((version) => version.version_number != null), [versionList]);
  const versionAuthorName = (userId: string) => {
    const option = contributorOptions.find((row) => row.id === userId);
    return option
      ? contributorLabel(option)
      : (Array.isArray(doc?.contributors) ? doc.contributors : []).find((row: any) => row?.user_id === userId)?.user_name;
  };
  const activityList = React.useMemo(() => activities || EMPTY_ACTIVITY_LIST, [activities]);

  const handleFormChange = React.useCallback((field: string, value: any) => {
    formVersionRef.current += 1;
    updateForm((prev: any) => {
      const next = { ...prev, [field]: value };
      if (
        field === 'document_type_id'
        && prev.template_document_id
        && prev.template_document_type_id
        && value
        && value !== prev.template_document_type_id
      ) {
        next.template_document_id = null;
        next.template_document_title = '';
        next.template_document_type_id = null;
        next.template_document_type_name = '';
      }
      return next;
    });
    setDirty(true);
  }, []);

  // A committed title goes through the save of the form: the autosave, under the lock.
  const handleTitleSave = React.useCallback(
    (value: string) => handleFormChange('title', value),
    [handleFormChange],
  );

  const handleContentMarkdownChange = React.useCallback(
    (value: string) => {
      formVersionRef.current += 1;
      contentDraftRef.current = value;
      updateForm((prev: any) => ({ ...prev, content_markdown: value }));
      setDirty(true);
      const nextHasText = !!String(value || '').trim();
      setContentHasText((prev) => (prev === nextHasText ? prev : nextHasText));
    },
    [],
  );

  const getCurrentContentMarkdown = React.useCallback(
    () => normalizeMarkdownForRichTextEditor(contentDraftRef.current),
    [],
  );

  /** The list on the document's library, or on one of its folders. */
  const listUrl = (folderId?: string) => {
    const sp = new URLSearchParams();
    if (workspaceLibrarySlug) sp.set('library', workspaceLibrarySlug);
    sp.set('allLibraries', '0');
    if (folderId) sp.set('folder_id', folderId);
    return `/knowledge?${sp.toString()}`;
  };

  const handleContributorAssignmentsChange = React.useCallback((next: ContributorAssignments) => {
    contributorsSaveVersionRef.current += 1;
    setContributorAssignments((prev) => ({
      ...next,
      owner_user_id: next.owner_user_id || prev.owner_user_id || profile?.id || null,
    }));
    setContributorsError(null);
    setContributorsDirty(true);
  }, [profile?.id]);

  const handleClassificationRowsChange = React.useCallback((rows: ClassificationRow[]) => {
    classificationsSaveVersionRef.current += 1;
    setClassificationRows(rows);
    setClassificationsDirty(true);
  }, []);

  const handleRelationSelectionsChange = React.useCallback((key: RelationKey, values: RelationOption[]) => {
    relationsSaveVersionRef.current += 1;
    setRelationSelections((prev) => ({ ...prev, [key]: values }));
    setRelationsError(null);
    setRelationsDirty(true);
  }, []);

  const handleDocumentImportError = React.useCallback((e: unknown) => {
    const status = Number((e as any)?.response?.status || 0);
    if (status === 423 || status === 410) {
      leaveLostLock(e);
      return;
    }
    setError(getApiErrorMessage(e, t, t('workspace.messages.importFailed')));
  }, [leaveLostLock, t]);

  const handleDocumentImport = React.useCallback(async (selectedFile: File): Promise<ImportDocumentResult> => {
    if (isCreate) {
      throw new Error(t('workspace.messages.importAvailableAfterCreate'));
    }
    if (!lockToken) {
      throw new Error(t('workspace.messages.acquireLockBeforeImport'));
    }
    return importMarkdownDocument(`/knowledge/${id}/import`, selectedFile, {
      headers: { 'X-Lock-Token': lockToken },
    });
  }, [id, isCreate, lockToken, t]);

  const handleDocumentImported = React.useCallback((result: ImportDocumentResult) => {
    setError(null);
    formVersionRef.current += 1;
    contentDraftRef.current = result.markdown;
    setContentHasText(!!String(result.markdown || '').trim());
    updateForm((prev: any) => ({ ...prev, content_markdown: result.markdown }));
    setDirty(true);
    setContentResetNonce((prev) => prev + 1);
    window.setTimeout(() => {
      setContentFocusNonce((prev) => prev + 1);
    }, 0);
  }, []);

  // Save relations
  const saveRelationsMutation = useMutation({
    mutationFn: async ({ documentId, selections }: RelationSaveRequest) => {
      if (isCreate) return;
      const nextSelections = cloneRelationSelections(selections);
      const payload = buildRelationPayload(nextSelections);
      const readableKeys = readableRelationKeysRef.current;
      await Promise.all(
        (Object.keys(payload) as RelationKey[]).filter((key) => readableKeys.includes(key)).map((key) => api.post(
          `/knowledge/${documentId}/relations/${key}/bulk-replace`,
          { [RELATION_BODY_KEYS[key]]: payload[key] },
        )),
      );
      const cacheValue = buildRelationCacheValue(nextSelections);
      return Object.fromEntries(readableKeys.map((key) => [key, cacheValue[key]]));
    },
    onSuccess: async (nextRelations, variables) => {
      if (variables.version !== relationsSaveVersionRef.current) return;
      updateDocumentCache((current) => ({
        ...current,
        relations: nextRelations || current?.relations || {},
      }), variables.documentId);
      if (variables.documentId !== shownIdRef.current) return;
      setRelationsError(null);
      setRelationsDirty(false);
    },
    onError: (e: any, variables) => {
      if (variables.version !== relationsSaveVersionRef.current) return;
      if (variables.documentId !== shownIdRef.current) return;
      setRelationsError(getApiErrorMessage(e, t, t('workspace.messages.saveRelationsFailed')));
    },
  });

  // Save classifications
  const saveClassificationsMutation = useMutation({
    mutationFn: async ({ documentId, rows: rowsToSave }: ClassificationSaveRequest) => {
      if (isCreate) return;
      const rows = rowsToSave
        .filter((row) => !!row.category_id)
        .map((row) => ({ category_id: row.category_id, stream_id: row.stream_id || null }));
      await api.post(`/knowledge/${documentId}/classifications/bulk-replace`, { classifications: rows });
      return rows;
    },
    onSuccess: async (rows, variables) => {
      if (variables.version !== classificationsSaveVersionRef.current) return;
      updateDocumentCache((current) => ({
        ...current,
        classifications: rows || [],
      }), variables.documentId);
      if (variables.documentId !== shownIdRef.current) return;
      setClassificationError(null);
      setClassificationsDirty(false);
    },
    onError: (e: any, variables) => {
      if (variables.version !== classificationsSaveVersionRef.current) return;
      if (variables.documentId !== shownIdRef.current) return;
      setClassificationError(getApiErrorMessage(e, t, t('workspace.messages.saveClassificationsFailed')));
    },
  });

  const saveContributorsMutation = useMutation({
    mutationFn: async ({ documentId, assignments }: ContributorSaveRequest) => {
      if (isCreate) return;
      const ownerUserId = assignments.owner_user_id || profile?.id || null;
      if (!ownerUserId) {
        throw new Error(t('workspace.messages.selectOwnerBeforeSaving'));
      }
      const rows = [
        { user_id: ownerUserId, role: 'owner', is_primary: true },
        ...Array.from(new Set(assignments.author_user_ids.filter(Boolean)))
          .map((user_id) => ({ user_id, role: 'author', is_primary: false })),
        ...Array.from(new Set(assignments.reviewer_user_ids.filter(Boolean)))
          .map((user_id) => ({ user_id, role: 'reviewer', is_primary: false })),
        ...Array.from(new Set(assignments.approver_user_ids.filter(Boolean)))
          .map((user_id) => ({ user_id, role: 'validator', is_primary: false })),
      ];
      const nextContributors = buildContributorCacheValue(assignments);
      await api.post(`/knowledge/${documentId}/contributors/bulk-replace`, { contributors: rows });
      return nextContributors;
    },
    onSuccess: async (nextContributors, variables) => {
      if (variables.version !== contributorsSaveVersionRef.current) return;
      updateDocumentCache((current) => ({
        ...current,
        contributors: nextContributors || current?.contributors || [],
      }), variables.documentId);
      if (variables.documentId !== shownIdRef.current) return;
      setContributorsError(null);
      setContributorsDirty(false);
    },
    onError: (e: any, variables) => {
      if (variables.version !== contributorsSaveVersionRef.current) return;
      if (variables.documentId !== shownIdRef.current) return;
      setContributorsError(getApiErrorMessage(e, t, t('workspace.messages.saveContributorsFailed')));
    },
  });

  // The properties go one at a time too, by family: leaving waits for the save on its way, and sends
  // again only what changed since or was refused. Each save names its document, and none starts
  // while another one loads (`doc`): the choices held are still those of the document left.
  const propertySavesRef = React.useRef<Record<string, { version: number; save: Promise<unknown> }>>({});
  const saveProperty = React.useCallback((family: string, version: number, send: () => Promise<unknown>) => {
    const last = propertySavesRef.current[family];
    if (last?.version === version) return last.save;
    const save = last ? last.save.catch(() => undefined).then(send) : send();
    propertySavesRef.current[family] = { version, save };
    save.catch(() => {
      if (propertySavesRef.current[family]?.save === save) delete propertySavesRef.current[family];
    });
    return save;
  }, []);

  React.useEffect(() => {
    if (isCreate || !doc || !relationsDirty || saveRelationsMutation.isPending) return;
    const version = relationsSaveVersionRef.current;
    if (relationsAutosaveAttemptedVersionRef.current === version) return;
    const selections = cloneRelationSelections(relationSelections);
    const timer = window.setTimeout(() => {
      relationsAutosaveAttemptedVersionRef.current = version;
      saveProperty('relations', version, () => saveRelationsMutation.mutateAsync({ documentId: id, selections, version })).catch(() => undefined);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    cloneRelationSelections,
    isCreate,
    relationSelections,
    relationsDirty,
    saveRelationsMutation.isPending,
    saveRelationsMutation.mutateAsync,
    saveProperty,
  ]);

  React.useEffect(() => {
    if (isCreate || !doc || !classificationsDirty || saveClassificationsMutation.isPending) return;
    if (classificationRows.some((row) => !row.category_id)) return;
    const version = classificationsSaveVersionRef.current;
    if (classificationsAutosaveAttemptedVersionRef.current === version) return;
    const rows = classificationRows.map((row) => ({ ...row }));
    const timer = window.setTimeout(() => {
      classificationsAutosaveAttemptedVersionRef.current = version;
      saveProperty('classifications', version, () => saveClassificationsMutation.mutateAsync({ documentId: id, rows, version })).catch(() => undefined);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    classificationRows,
    classificationsDirty,
    isCreate,
    saveClassificationsMutation.isPending,
    saveClassificationsMutation.mutateAsync,
    saveProperty,
  ]);

  React.useEffect(() => {
    if (isCreate || !doc || !contributorsDirty || saveContributorsMutation.isPending) return;
    const version = contributorsSaveVersionRef.current;
    if (contributorsAutosaveAttemptedVersionRef.current === version) return;
    const assignments = cloneContributorAssignments(contributorAssignments);
    const timer = window.setTimeout(() => {
      contributorsAutosaveAttemptedVersionRef.current = version;
      saveProperty('contributors', version, () => saveContributorsMutation.mutateAsync({ documentId: id, assignments, version })).catch(() => undefined);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    cloneContributorAssignments,
    contributorAssignments,
    contributorsDirty,
    isCreate,
    saveContributorsMutation.isPending,
    saveContributorsMutation.mutateAsync,
    saveProperty,
  ]);

  // A decision is about the text read: it carries its revisions, and a text that changed since is
  // read again before the person decides.
  const decisionMutation = useMutation({
    mutationFn: async (action: 'approve' | 'request-changes') => {
      const { revision, draft_revision } = writes.lastRead(id);
      await api.post(`/knowledge/${id}/workflow/${action}`, { comment: decisionNote.trim() || undefined, revision, draft_revision });
    },
    onSuccess: async () => {
      setError(null);
      setDecisionNote('');
      await refetch();
      await refreshTrails(id);
    },
    onError: async (e: any, action) => {
      if (getApiErrorCode(e) === 'document_revision_conflict') {
        setError(t('workspace.messages.textChangedBeforeDecision'));
        await refetch();
        return;
      }
      setError(getApiErrorMessage(e, t, action === 'approve'
        ? t('workspace.messages.approveWorkflowFailed')
        : t('workspace.messages.requestChangesFailed')));
    },
  });

  const cancelWorkflowMutation = useMutation({
    mutationFn: async () => {
      await api.post(`/knowledge/${id}/workflow/cancel`);
    },
    onSuccess: async () => {
      setError(null);
      setEditMode(false);
      setLockToken(null);
      setLockExpiresAt(null);
      await refetch();
      await refreshTrails(id);
      await startEdit({ silentConflict: true });
    },
    onError: (e: any) => {
      setError(getApiErrorMessage(e, t, t('workspace.messages.cancelReviewFailed')));
    },
  });

  // What the form still has to save, what was typed during the save on its way included.
  const { mutateAsync: saveForm } = saveMutation;
  const flushForm = React.useCallback(async () => {
    await writes.settled();
    while (formVersionRef.current !== savedFormVersionRef.current) await saveForm('autosave');
  }, [saveForm, writes]);

  // What is still pending on the document: its form, relations, classifications and contributors.
  const flushWorkspace = React.useCallback(async () => {
    await flushForm();

    if (relationsDirty) {
      const version = relationsSaveVersionRef.current;
      relationsAutosaveAttemptedVersionRef.current = version;
      await saveProperty('relations', version, () => saveRelationsMutation.mutateAsync({
        documentId: id,
        selections: cloneRelationSelections(relationSelections),
        version,
      }));
    }

    if (classificationsDirty) {
      const version = classificationsSaveVersionRef.current;
      classificationsAutosaveAttemptedVersionRef.current = version;
      await saveProperty('classifications', version, () => saveClassificationsMutation.mutateAsync({
        documentId: id,
        rows: classificationRows.map((row) => ({ ...row })),
        version,
      }));
    }

    if (contributorsDirty) {
      const version = contributorsSaveVersionRef.current;
      contributorsAutosaveAttemptedVersionRef.current = version;
      await saveProperty('contributors', version, () => saveContributorsMutation.mutateAsync({
        documentId: id,
        assignments: cloneContributorAssignments(contributorAssignments),
        version,
      }));
    }
  }, [
    classificationRows,
    classificationsDirty,
    cloneContributorAssignments,
    cloneRelationSelections,
    contributorAssignments,
    contributorsDirty,
    flushForm,
    id,
    relationSelections,
    relationsDirty,
    saveClassificationsMutation,
    saveContributorsMutation,
    saveProperty,
    saveRelationsMutation,
  ]);

  // Done: what is pending is saved, then the lock is released. `then` runs after that: Create of a
  // document being created closes it.
  const handleDoneEditing = React.useCallback(async (then?: () => void) => {
    if (textHeld) return;
    setTextHeld(true);
    try {
      await flushWorkspace();
      setEditMode(false);
      await releaseLock();
      setError(null);
      then?.();
    } catch {
      // Individual mutations surface errors and edit mode remains active.
    } finally {
      setTextHeld(false);
    }
  }, [textHeld, flushWorkspace, releaseLock]);

  // Publish: what is pending goes first, and a refusal stops there. The person may go on typing:
  // what comes after is the next draft.
  const publish = async () => {
    try {
      await flushWorkspace();
      await documentWrite.mutateAsync({
        failure: t('workspace.messages.publishFailed'),
        send: async ({ revision, draft_revision, status }) => {
          const res = await api.post(`/knowledge/${id}/publish`, { revision, draft_revision });
          if (shownIdRef.current === id) {
            // Kept here for a form modified meanwhile, which does not take the document in: its next
            // save would send the former status, and take the publication back.
            updateForm((prev: any) => (prev.status === status ? { ...prev, status: res.data?.status ?? status } : prev));
          }
          return res;
        },
      });
    } catch {
      // Individual mutations surface errors.
    }
  };
  const publishRef = React.useRef(publish);
  publishRef.current = publish;

  // A write that replaces the text, or gives the lock back: nothing is typed until it has answered.
  const replaceText = async (write: () => Promise<unknown>): Promise<boolean> => {
    if (textHeld) return false;
    setTextHeld(true);
    try {
      await flushWorkspace();
      await write();
      return true;
    } catch {
      // Individual mutations surface errors.
      return false;
    } finally {
      setTextHeld(false);
    }
  };

  const revertTo = (version: number | string) => replaceText(() => documentWrite.mutateAsync({
    failure: t('workspace.messages.saveFailed'),
    send: () => api.post(`/knowledge/${id}/revert/${version}`, null, {
      headers: lockToken ? { 'X-Lock-Token': lockToken } : undefined,
    }),
  }));

  const backToPublished = async () => {
    const confirmed = await dialogs.confirm({
      title: t('workspace.actions.backToPublished'),
      message: t('workspace.messages.backToPublishedConfirm'),
      confirmLabel: t('workspace.actions.backToPublished'),
    });
    if (!confirmed || shownIdRef.current !== id) return;
    const done = await replaceText(() => documentWrite.mutateAsync({
      failure: t('workspace.messages.backToPublishedFailed'),
      send: ({ draft_revision }) => api.delete(`/knowledge/${id}/draft`, { data: { draft_revision } }),
    }));
    if (done) notify({ message: t('workspace.messages.backToPublishedDone') });
  };

  // The request gives the lock back on the server: everything is saved before. Its own refusal
  // shows in the window; a save refused before it, on the page.
  const requestReview = async (people: ReviewPeople) => {
    setReviewRefusal(null);
    let refused = false;
    await replaceText(async () => {
      try {
        const data = await writes.write(id, ({ revision, draft_revision }) => (
          api.post(`/knowledge/${id}/workflow/request`, { revision, draft_revision, ...people })
        ));
        if (shownIdRef.current === id) {
          setError(null);
          setEditMode(false);
          setLockToken(null);
          setLockExpiresAt(null);
        }
        await takeAnswer(id, data);
      } catch (e: any) {
        if (shownIdRef.current !== id) return;
        if (Number(e?.response?.status || 0) === 423) {
          leaveLostLock(e);
          return;
        }
        refused = true;
        setReviewRefusal(getApiErrorMessage(e, t, t('workspace.messages.requestReviewFailed')));
      }
    });
    if (!refused) setReviewDialogOpen(false);
  };

  // Leaving for another page: a document being written is saved and its lock released first, and a
  // save refused keeps the page open with its message. So does a text left unsaved by a lost lock.
  const leaveTo = (to: string) => {
    if (!isCreate && (editMode || hasLocalWorkspaceChangesRef.current)) void handleDoneEditing(() => navigate(to));
    else navigate(to);
  };
  const leaveToRef = React.useRef(leaveTo);
  leaveToRef.current = leaveTo;
  /** A link of the page: a plain click leaves as above, any other (a new tab) stays the browser's. */
  const followLink = React.useCallback((event: React.MouseEvent, to: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    leaveToRef.current(to);
  }, []);

  const openHistory = React.useCallback(() => setActiveTab(RECORD_HISTORY_TAB_KEY), []);

  const libraryListUrl = listUrl();
  // The way back gives the list as it was left: its search, its folder, its filters.
  const listLeftUrl = searchParams.has('library') ? `/knowledge${location.search}` : libraryListUrl;

  // Creation at the title: the new page creates the document when its title is committed, then the
  // document shows Done and Cancel until the person leaves it.
  const creationReturn = useCreationReturn(libraryListUrl);
  const creation = useRecordCreation({
    family: 'documents',
    apiBase: '/knowledge',
    recordId: !isCreate && doc?.id ? String(doc.id) : null,
    listPath: libraryListUrl,
    recordLabel: t('workspace.creation.record'),
    queryKeyPrefixes: ['knowledge'],
    onError: setError,
  });
  // The title committed before the library, the default type and the template were read waits for them.
  const createDefaultsReady = isCreate
    && librariesStatus !== 'pending'
    && documentTypesStatus !== 'pending'
    && (!templateDocumentIdParam || templateStatus !== 'pending');

  // The title creates the document with what the former Save sent (the template's content and
  // type, the folder, the relations of the address, the person as owner), then takes its lock and
  // moves to it, still in edit mode (React Router keeps this instance).
  const titleCreation = useTitleCreation<{ id: string; item_ref?: string; item_number?: number }>({
    isCreate,
    requiredMessage: t('common:creation.titleRequired'),
    ready: createDefaultsReady,
    post: async (value) => {
      if (!workspaceLibraryId || !activeCreateLibrary?.can_write) throw NO_DESTINATION_LIBRARY;
      const payload = {
        title: value,
        summary: form.summary,
        content_markdown: normalizeMarkdownForRichTextEditor(contentDraftRef.current || templateDoc?.content_markdown || ''),
        status: form.status,
        folder_id: form.folder_id || null,
        library_id: workspaceLibraryId,
        document_type_id: form.document_type_id || templateDoc?.document_type_id || defaultDocumentTypeId || null,
        template_document_id: form.template_document_id || null,
        relations: buildRelationPayload(relationSelections),
        ...(profile?.id ? { owner_user_id: profile.id } : {}),
      };
      return (await api.post('/knowledge', payload)).data || {};
    },
    onCreated: async (created, token, stillHere) => {
      try {
        const lockRes = await api.post(`/knowledge/${created.id}/locks`);
        setLockToken(lockRes.data?.lock_token || null);
        setLockExpiresAt(lockRes.data?.expires_at || null);
      } catch {
        // No lock: the person can enter edit mode again by hand.
      }
      const itemRef = created.item_ref || `DOC-${created.item_number}`;
      // The create answers with the row alone, without its owner, relations and classifications:
      // the page opens on the document as read, its first state (the row if the read fails).
      const full = await api.get(`/knowledge/${created.id}`).then((r) => r.data).catch(() => null);
      // The person left meanwhile: the document is kept, nobody is brought back to it.
      if (!stillHere()) return;
      creation.startCreation({ recordId: created.id, token, returnTo: creationReturn });
      qc.setQueryData(['knowledge', itemRef], full || created);
      const sp = new URLSearchParams();
      if (workspaceLibrarySlug) sp.set('library', workspaceLibrarySlug);
      sp.set('allLibraries', '0');
      navigate(`/knowledge/${itemRef}?${sp.toString()}`, { replace: true });
    },
    errorMessage: (err) => (err === NO_DESTINATION_LIBRARY
      ? t('workspace.messages.noDestinationLibrary')
      : getDocumentSaveErrorMessage(err, t, t('workspace.messages.saveFailed'))),
    onStart: () => setError(null),
  });

  // Create on the new page, where the title is the only field; Done on the document being created:
  // what is pending is saved and the lock released, as the editing Done does, then the document is
  // kept and closed.
  const createAction = React.useCallback(() => {
    if (isCreate) {
      titleCreation.create();
      return;
    }
    void handleDoneEditing(() => creation.finishCreation());
  }, [creation, handleDoneEditing, isCreate, titleCreation]);

  // Cancel: the new page is left; the document being created is deleted (its lock goes with it),
  // after a confirmation when more than its title was given, counted once what is pending is saved.
  const cancelAction = React.useCallback(async () => {
    if (isCreate) {
      navigate(creationReturn);
      return;
    }
    try {
      await flushWorkspace();
    } catch {
      // Cancelled all the same: what could not be saved goes with the document.
    }
    // The lock is not released on the way out of a deleted document; kept if the person keeps it.
    const heldToken = lockTokenRef.current;
    lockTokenRef.current = null;
    const deleted = await creation.cancelCreation();
    if (!deleted && lockTokenRef.current === null) lockTokenRef.current = heldToken;
  }, [creation, creationReturn, flushWorkspace, isCreate, navigate]);

  const reviewStage = doc?.workflow?.current_stage || null;
  const canDecideReview = Array.isArray(doc?.workflow?.participants)
    && doc.workflow.participants.some((row: any) => row?.user_id === profile?.id && row?.stage === reviewStage && row?.decision === 'pending');
  const decision = React.useMemo(() => ({
    canDecide: canDecideReview,
    pending: decisionMutation.isPending,
    note: decisionNote,
    onNoteChange: setDecisionNote,
    onApprove: () => decisionMutation.mutate('approve'),
    onRequestChanges: () => decisionMutation.mutate('request-changes'),
  }), [canDecideReview, decisionMutation.isPending, decisionMutation.mutate, decisionNote]);

  // The status of a document never published publishes it, as the button does.
  const isUnpublished = doc?.status === 'draft' && !doc?.is_managed_integrated_document;
  const handlePropertyChange = React.useCallback((field: string, value: any) => {
    if (field === 'status' && value === 'published' && isUnpublished) void publishRef.current();
    else handleFormChange(field, value);
  }, [handleFormChange, isUnpublished]);

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress size={30} />
      </Box>
    );
  }

  if (documentLoadErrorKind) {
    const backToLibrary = () => {
      deniedDocumentIdRef.current = null;
      dropCachedDocument(id);
      navigate('/knowledge');
    };
    return (
      <Stack spacing="10px" sx={{ maxWidth: 520, py: 8, mx: 'auto', textAlign: 'center', alignItems: 'center' }}>
        <Typography sx={{ fontSize: 16, fontWeight: 500, color: 'kanap.text.primary' }}>
          {documentAccessDenied
            ? t('workspace.errors.notFoundTitle')
            : t('workspace.errors.loadFailedTitle')}
        </Typography>
        <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
          {documentAccessDenied
            ? t('workspace.errors.notFoundBody')
            : t('workspace.errors.loadFailedBody')}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ pt: '6px' }}>
          {!documentAccessDenied && (
            <Button variant="action" size="small" onClick={() => { void refetch(); }}>
              {t('common:buttons.retry')}
            </Button>
          )}
          <Button variant="action" size="small" onClick={backToLibrary}>
            {t('workspace.errors.backToLibrary')}
          </Button>
        </Stack>
      </Stack>
    );
  }

  const libraryName = knowledgeLibraryName(
    t,
    isCreate ? activeCreateLibrary : { slug: doc?.library_slug, name: doc?.library_name },
  );
  const workflow = doc?.workflow || null;
  const workflowActive = !!workflow?.is_active;
  const isValidatedCurrentRevision = !!doc?.is_validated_current_revision;
  const validatedAtLabel = formatShortInstantDate(doc?.validated_at, locale) || null;
  const isManagedIntegratedDocument = !isCreate && !!doc?.is_managed_integrated_document;
  const canWriteLibrary = isCreate ? !!activeCreateLibrary?.can_write : !!doc?.can_write;
  const canManageDocument = canManageDocumentGlobal && canWriteLibrary;
  const isLockedByAnotherUser = !!activeLockInfo?.holder_user_id && activeLockInfo.holder_user_id !== profile?.id;
  const workspaceReadOnly = !isCreate && (isLockedByAnotherUser || !canWriteLibrary);
  const canEditContent = canManageDocument && !textHeld && (isCreate || (!workflowActive && editMode && !!lockToken));
  const lockHolderLabel = activeLockInfo?.holder_name || t('workspace.values.anotherUser');
  const mayChangeDraft = !isCreate && !creation.beingCreated && canManageDocument && !isManagedIntegratedDocument && !workflowActive && !isLockedByAnotherUser;
  const offersReview = mayChangeDraft && !['archived', 'obsolete'].includes(String(form.status || ''));
  const offersPublish = offersReview && (isUnpublished || !!doc?.draft);
  const workspaceSavePending = saveMutation.isPending
    || saveRelationsMutation.isPending
    || saveClassificationsMutation.isPending
    || saveContributorsMutation.isPending
    || textHeld;
  const lockExpiryLabel = (() => {
    if (!activeLockInfo?.expires_at) return null;
    const dt = new Date(activeLockInfo.expires_at);
    if (Number.isNaN(dt.getTime())) return null;
    return formatShortDateTime(dt, locale);
  })();
  const showReadOnlyAccessNotice = (!isCreate && !canManageDocument) || (isCreate && !!activeCreateLibrary && !canManageDocument);

  const exportTitle = String(form.title || (!isCreate ? doc?.item_ref : '') || 'knowledge-document');
  const beingWritten = !isCreate && !workflowActive && editMode && canManageDocument;
  // A document being created shows Edit once its lock is lost, never while Done closes it.
  const offersEdit = !isCreate && !beingWritten && !(creation.beingCreated && textHeld);

  const notices = [
    // What the properties could not save is said here too: their panel may be closed.
    ...Array.from(new Set([error, contributorsError, classificationError, relationsError])).map((message) => (
      message && <Alert key={message} severity="error">{message}</Alert>
    )),
    // `can_write` is the capability the backend returns for this document; for a managed integrated
    // document it follows the source item (its status and its own permissions), so the edit actions
    // stay hidden instead of failing on click.
    showReadOnlyAccessNotice && isManagedIntegratedDocument && (
      <Alert key="managed" severity="info">{t('workspace.messages.managedReadOnly')}</Alert>
    ),
    workflowActive && <Alert key="review" severity="info">{t('workspace.messages.inReview')}</Alert>,
    isLockedByAnotherUser && (
      <Alert
        key="lock"
        severity="info"
        action={canManageDocument && !workflowActive ? (
          <Button size="small" onClick={() => { void startEdit(); }}>
            {t('workspace.actions.retryLock')}
          </Button>
        ) : undefined}
      >
        {t('workspace.messages.lockedByUser', {
          user: lockHolderLabel,
          until: lockExpiryLabel ? t('workspace.messages.lockUntil', { value: lockExpiryLabel }) : '',
        })}
      </Alert>
    ),
  ].filter(Boolean);

  // The tree names the folders above the document's own, which the document alone does not.
  const treePath = folderPath(folderTree?.items ?? [], form.folder_id || null);
  const folders = treePath.length > 0 || !form.folder_id || form.folder_id !== doc?.folder_id
    ? treePath
    : [{ id: doc.folder_id, name: doc.folder_name, system_key: doc.folder_system_key }];
  const crumb = (key: string, to: string, label: string) => (
    <MLink key={key} component={Link} underline="hover" color="inherit" to={to} onClick={(event: React.MouseEvent) => followLink(event, to)} sx={{ display: 'block' }}>
      <TextTooltip cutOnly title={label} sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</TextTooltip>
    </MLink>
  );

  return (
    <PortfolioDetailWorkspaceShell
      breadcrumb={(
        <Breadcrumbs
          aria-label={t('common:labels.breadcrumb')}
          sx={{
            fontSize: 13,
            color: 'kanap.text.tertiary',
            // One line: the names are cut before the actions of the bar go to a second one.
            '& .MuiBreadcrumbs-ol': { flexWrap: 'nowrap' },
            '& .MuiBreadcrumbs-li': { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            '& .MuiBreadcrumbs-li:last-of-type': { flexShrink: 0 },
          }}
        >
          {crumb('knowledge', '/knowledge', t('workspace.breadcrumbs.knowledge'))}
          {libraryName && crumb('library', libraryListUrl, libraryName)}
          {folders.map((folder) => crumb(folder.id, listUrl(folder.id), knowledgeFolderName(t, folder)))}
          <Box component="span" sx={{ color: 'kanap.text.primary' }}>
            {isCreate
              ? t('workspace.breadcrumbs.newDocument')
              : (doc?.item_ref || (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id ?? '') ? '' : id))}
          </Box>
        </Breadcrumbs>
      )}
      actions={(
        <>
          {!!doc?.id && (
            <SendLinkButton
              size="small"
              itemType="document"
              itemId={doc.id}
              itemName={String(doc.title || doc.item_ref || '')}
              itemNumber={doc.item_number ?? null}
              itemRef={doc.item_ref ?? null}
            />
          )}
          {beingWritten && (
            <ImportButton
              buttonVariant="action"
              onImportFile={handleDocumentImport}
              onImported={handleDocumentImported}
              onError={handleDocumentImportError}
              hasContent={contentHasText}
              disabled={!canEditContent}
            />
          )}
          {/* A new document has nothing to export until its template gives it a text. */}
          {(!isCreate || contentHasText) && (
            <ExportButton
              buttonVariant="action"
              content={form.content_markdown || ''}
              title={exportTitle}
              disabled={!contentHasText}
              getContent={getCurrentContentMarkdown}
            />
          )}
          {offersReview && (
            <Button
              variant="action"
              size="small"
              disabled={textHeld}
              onClick={() => { setReviewRefusal(null); setReviewDialogOpen(true); }}
            >
              {t('workspace.actions.requestReview')}
            </Button>
          )}
          {/* Before Edit or Done, which keep their place at the end when a first save makes the draft. */}
          {offersPublish && (
            <Button variant="action-primary" size="small" disabled={textHeld || documentWrite.isPending} onClick={() => { void publish(); }}>
              {t('workspace.actions.publish')}
            </Button>
          )}
          {offersEdit && !workflowActive && canManageDocument && (
            <Button variant={offersPublish ? 'action' : 'action-primary'} size="small" disabled={textHeld || documentWrite.isPending} onClick={() => { void startEdit(); }}>
              {isLockedByAnotherUser ? t('workspace.actions.retryLock') : t('workspace.actions.edit')}
            </Button>
          )}
          {offersEdit && workflowActive && canManageDocument && (
            <Button
              variant="action-primary"
              size="small"
              onClick={() => cancelWorkflowMutation.mutate()}
              disabled={cancelWorkflowMutation.isPending}
            >
              {t('workspace.actions.cancelReviewAndEdit')}
            </Button>
          )}
          {(isCreate ? canManageDocumentGlobal : creation.beingCreated) && (
            <CreationActions
              done={!isCreate}
              busy={creation.cancelling || textHeld}
              writing={titleCreation.writing}
              onCreate={createAction}
              onCancel={() => { void cancelAction(); }}
            />
          )}
          {beingWritten && !creation.beingCreated && (
            <Button variant={isManagedIntegratedDocument ? 'action-primary' : 'action'} size="small" onClick={() => { void handleDoneEditing(); }} disabled={workspaceSavePending}>
              {t('workspace.actions.done')}
            </Button>
          )}
        </>
      )}
      backLabel={t('workspace.breadcrumbs.knowledge')}
      onBack={() => { if (isCreate) void cancelAction(); else leaveTo(listLeftUrl); }}
      isCreate={isCreate}
      readOnly={showReadOnlyAccessNotice && !isManagedIntegratedDocument}
      title={isCreate ? '' : displayTitle}
      titleFallback={isCreate ? t('workspace.fields.titlePlaceholder') : t('workspace.values.untitled')}
      titleEditor={(
        <EditableTitle
          value={isCreate ? '' : displayTitle}
          fallback={isCreate ? t('workspace.fields.titlePlaceholder') : t('workspace.values.untitled')}
          canEdit={isCreate ? canManageDocumentGlobal : canEditContent && !isManagedIntegratedDocument}
          autoEdit={isCreate}
          emphasizeEmpty={isCreate}
          error={isCreate ? titleCreation.titleError : undefined}
          focusRequest={titleCreation.focusRequest}
          onDraftChange={isCreate ? titleCreation.onTitleDraftChange : undefined}
          onCancel={isCreate ? () => { void cancelAction(); } : undefined}
          onSave={(value) => {
            if (isCreate) {
              titleCreation.commit(value);
              return;
            }
            handleTitleSave(value);
          }}
          // Tab goes on to the text of a document, when it is on screen. In a new one the creation
          // frame gives the title, and the document created puts the cursor in its text.
          onTab={!isCreate && activeTab === 'document' ? () => setContentFocusNonce((n) => n + 1) : undefined}
        />
      )}
      metadata={!isCreate && doc ? (
        <Box sx={{ display: 'contents', color: 'kanap.text.tertiary' }}>
          {doc.item_number && (
            <TextTooltip asChild title={t('workspace.messages.clickToCopyReference')}>
              <Box
                component="span"
                sx={{ fontFamily: MONO_FONT_FAMILY, cursor: 'pointer', '&:hover': { color: 'kanap.text.primary' } }}
                onClick={() => navigator.clipboard.writeText(`DOC-${doc.item_number}`)}
              >
                DOC-{doc.item_number}
              </Box>
            </TextTooltip>
          )}
          {isManagedIntegratedDocument && <span>{t('workspace.values.integrated')}</span>}
          {isValidatedCurrentRevision && <ValidatedBadge size="small" validatedAtLabel={validatedAtLabel} />}
          <DocumentStatus status={form.status} inReview={workflowActive} />
          {Number(doc.current_version_number) > 0 && <span>v{doc.current_version_number}</span>}
          {!!doc.draft && <Box component="span" sx={{ color: 'kanap.text.primary' }}>{t('workspace.values.unpublishedChanges')}</Box>}
          {!!doc.draft && mayChangeDraft && (
            <MLink
              component="button"
              type="button"
              underline="hover"
              disabled={textHeld || documentWrite.isPending}
              onClick={() => { void backToPublished(); }}
              sx={{ fontSize: 12 }}
            >
              {t('workspace.actions.backToPublished')}
            </MLink>
          )}
          {ownerLabel && (
            <TextTooltip asChild title={t('workspace.values.ownerLabel', { value: ownerLabel })}>
              <Box component="span" sx={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ownerLabel}</Box>
            </TextTooltip>
          )}
          {doc.updated_at && <span>{t('common:dashboard.tiles.updated', { date: formatShortInstantDate(doc.updated_at, locale) })}</span>}
        </Box>
      ) : undefined}
      notices={notices.length > 0 ? notices : undefined}
      tabs={[
        { key: 'document', label: t('shared.document') },
        // Without a family the person reads, there is nothing to say about the links.
        ...(readableRelationKeys.length > 0 ? [{ key: 'relations', label: t('portfolio:labels.relations'), disabled: isCreate }] : []),
        { key: 'comments', label: t('sidebar.tabs.comments'), disabled: isCreate },
        ...(isCreate ? [] : [{ key: RECORD_HISTORY_TAB_KEY, label: t('sidebar.tabs.history') }]),
      ]}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      drawerStorageKey="kanap.knowledge.drawerOpen"
      properties={(
        <CreationFrame dimmed={isCreate}>
          <KnowledgePropertiesPanel
            doc={doc}
            form={propertiesForm}
            onChange={handlePropertyChange}
            isCreate={isCreate}
            canEdit={canEditContent && !workspaceReadOnly}
            libraryId={workspaceLibraryId}
            currentUserId={profile?.id || null}
            contributorAssignments={contributorAssignments}
            onContributorAssignmentsChange={handleContributorAssignmentsChange}
            classificationRows={classificationRows}
            onClassificationRowsChange={handleClassificationRowsChange}
            versions={numberedVersions}
            onOpenHistory={openHistory}
            activities={activityList}
            decision={decision}
            onFollowLink={followLink}
          />
        </CreationFrame>
      )}
    >
      {/* The editor stays mounted behind the other tabs: the cursor and the undo steps are kept. */}
      <Box
        ref={editorHostRef}
        hidden={activeTab !== 'document'}
        data-creation-description={canEditContent ? '' : undefined}
        sx={{ flex: '1 1 0px', minHeight: { xs: '60vh', md: 320 } }}
      >
        <CreationFrame dimmed={isCreate}>
          <React.Suspense fallback={<MarkdownEditorLoadingFallback minRows={editorRows} />}>
            <MarkdownEditor
              key={`${activeEditorDocumentId}:${contentResetNonce}`}
              value={displayContentMarkdown}
              onChange={handleContentMarkdownChange}
              disabled={!canEditContent}
              focusNonce={contentFocusNonce}
              refreshNonce={contentResetNonce}
              onImageUpload={!isCreate ? uploadInlineImage : undefined}
              onImageUrlImport={!isCreate ? importInlineImageUrl : undefined}
              minRows={editorRows}
              maxRows={editorRows}
              fillHeight
              fullToolbar
              hideToolbarUntilFocus
              surface
            />
          </React.Suspense>
        </CreationFrame>
      </Box>
      {activeTab === 'relations' && (
        <KnowledgeRelationsTab
          relationKeys={readableRelationKeys}
          relationSelections={relationSelections}
          onRelationSelectionsChange={handleRelationSelectionsChange}
          canEdit={canEditContent && !workspaceReadOnly && !isManagedIntegratedDocument}
          hint={isManagedIntegratedDocument ? t('sidebar.tooltips.managedRelations') : undefined}
          onFollowLink={followLink}
        />
      )}
      {activeTab === 'comments' && (
        <KnowledgeCommentsTab
          activities={activityList}
          canComment={canManageDocument && !workspaceReadOnly}
          text={commentText}
          onTextChange={setCommentText}
          onPost={() => commentMutation.mutate()}
          posting={commentMutation.isPending}
        />
      )}
      {activeTab === RECORD_HISTORY_TAB_KEY && doc?.id && (
        <KnowledgeHistoryTab
          documentId={String(doc.id)}
          versions={versionList}
          authorName={versionAuthorName}
          onRevertVersion={beingWritten && lockToken ? (version) => { void revertTo(version); } : undefined}
          reverting={textHeld}
        />
      )}
      {reviewDialogOpen && (
        <KnowledgeReviewRequestDialog
          documentPeople={{ reviewer_ids: contributorAssignments.reviewer_user_ids, approver_ids: contributorAssignments.approver_user_ids }}
          currentUserId={profile?.id || null}
          pending={textHeld}
          refusal={reviewRefusal}
          onRequest={(people) => { void requestReview(people); }}
          onClose={() => setReviewDialogOpen(false)}
        />
      )}
    </PortfolioDetailWorkspaceShell>
  );
}
