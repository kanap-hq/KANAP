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
import { pageScrollerOf } from '../../components/appScroll';
import { giveNestedText } from '../../components/markdownEditorNestedText';
import ExportButton from '../../components/ExportButton';
import ImportButton from '../../components/ImportButton';
import SendLinkButton from '../../components/workspace/SendLinkButton';
import { importDocument as importMarkdownDocument, type ImportDocumentResult } from '../../api/endpoints/import';
import { useAuth } from '../../auth/AuthContext';
import { useLeaveGuard } from '../../hooks/leaveGuard';
import { useLocale } from '../../i18n/useLocale';
import { formatShortInstantDate } from '../../lib/dateFormat';
import { buildInlineImageUrl, resolveInlineImageTenantSlug } from '../../utils/inlineImageUrls';
import { useTenant } from '../../tenant/TenantContext';
import { useRecentlyViewed } from '../workspace/hooks/useRecentlyViewed';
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
  type RelationSelections,
} from './components/knowledgeChoices';
import { getApiErrorCode, getApiErrorMessage, getDocumentSaveErrorMessage } from '../../utils/apiErrorMessage';
import { knowledgeFolderName, knowledgeLibraryName } from '../../utils/knowledgeNames';
import { normalizeMarkdownForRichTextEditor } from '../../lib/markdownEditorNormalization';
import { MONO_FONT_FAMILY } from '../../config/ThemeContext';
import { classifyKnowledgeLoadError, isKnowledgeDocumentAddress } from './knowledgeLoadError';
import {
  documentReadOf,
  isTextClosed,
  lockHolderOf,
  sameText,
  type DocumentLockHolder,
  type DocumentProperties,
  type DocumentRead,
  type DocumentText,
} from './documentRead';
import { useFamilySave } from './useFamilySave';
import { useTextPlace } from './useTextPlace';
import { carryTyping } from './textUnits';
import { createTyping } from './typedKeys';
import { isRefusalShown, leaveTitleField, lockHolderIn, useWritingSession, type SendDocument } from './useWritingSession';
import EditableTitle from '../../components/workspace/EditableTitle';
import { useNotify } from '../../components/notify/NotifyProvider';
import { RECORD_HISTORY_TAB_KEY, recordHistoryQueryKey } from '../../components/history/recordHistoryTabKey';
import { CreationActions, CreationPreview, useCreationReturn, useRecordCreation, useTitleCreation } from '../../components/workspace/creation';
import PortfolioDetailWorkspaceShell from '../portfolio/workspace/PortfolioDetailWorkspaceShell';

const MarkdownEditor = React.lazy(() => import('../../components/MarkdownEditor'));

/** A page on screen asks this often whether the document changed. */
const WATCH_MS = 10_000;
/** How long the page says that the document changed elsewhere. */
const CHANGE_SHOWN_MS = 20_000;

const RELATION_KEYS: RelationKey[] = ['applications', 'assets', 'projects', 'requests', 'tasks', 'incidents'];

/**
 * The families a document shows and saves: those it came with. The server leaves out the families
 * whose module the person does not read, and a family that is not shown is never written.
 */
function readableRelationKeysOf(relations: unknown): RelationKey[] {
  if (!relations || typeof relations !== 'object') return RELATION_KEYS;
  return RELATION_KEYS.filter((key) => Object.prototype.hasOwnProperty.call(relations, key));
}

const eachRelation = (rows: (key: RelationKey) => RelationOption[]) => (
  Object.fromEntries(RELATION_KEYS.map((key) => [key, rows(key)])) as RelationSelections
);

function relationSelectionsOf(relations: any): RelationSelections {
  return eachRelation((key) => (relations?.[key] || []).map((item: any) => ({
    id: item?.id || item,
    label: item?.label || item?.name || item?.title || item?.id || item,
  })));
}

const CREATE_RELATION_PARAMS: Record<RelationKey, string> = {
  applications: 'application_id',
  assets: 'asset_id',
  projects: 'project_id',
  requests: 'request_id',
  tasks: 'task_id',
  incidents: 'incident_id',
};

function buildCreateRelationSelections(searchParams: URLSearchParams): RelationSelections {
  return eachRelation((key) => {
    const value = String(searchParams.get(CREATE_RELATION_PARAMS[key]) || '').trim();
    return value ? [{ id: value, label: value }] : [];
  });
}

/** A record linked to the document, or taken off it. */
type LinkChange = { family: RelationKey; record: RelationOption; linked: boolean };

function applyLinks(selections: RelationSelections, changes: LinkChange[]): RelationSelections {
  return changes.reduce((rows, { family, record, linked }) => {
    const others = rows[family].filter((row) => row.id !== record.id);
    return { ...rows, [family]: linked ? [...others, record] : others };
  }, selections);
}

function classificationRowsOf(doc: any): ClassificationRow[] {
  return (Array.isArray(doc?.classifications) ? doc.classifications : [])
    .map((row: any) => ({ category_id: String(row?.category_id || ''), stream_id: row?.stream_id ? String(row.stream_id) : null }))
    .filter((row: ClassificationRow) => !!row.category_id);
}

function contributorAssignmentsOf(doc: any): ContributorAssignments {
  const contributors: any[] = Array.isArray(doc?.contributors) ? doc.contributors : [];
  const owner = contributors.find((row) => row?.role === 'owner' && row?.is_primary)
    || contributors.find((row) => row?.role === 'owner')
    || contributors[0];
  const idsOf = (role: string): string[] => Array.from(new Set(contributors
    .filter((row) => row?.role === role && row?.user_id)
    .map((row) => String(row.user_id))));
  return {
    owner_user_id: owner?.user_id ? String(owner.user_id) : null,
    author_user_ids: idsOf('author'),
    reviewer_user_ids: idsOf('reviewer'),
    approver_user_ids: idsOf('validator'),
  };
}

type DocumentForm = DocumentText & DocumentProperties;
const PROPERTY_FIELDS = Object.keys(documentReadOf(null).properties) as Array<keyof DocumentProperties>;
const formOf = (read: DocumentRead): DocumentForm => ({ ...read.typed, ...read.properties });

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

/** On the new page, the editor and the properties of the document to come, dimmed (`CreationPreview`). */
function CreationFrame({ dimmed, children }: { dimmed: boolean; children: React.ReactNode }) {
  if (!dimmed) return <>{children}</>;
  return <CreationPreview>{children}</CreationPreview>;
}

function MarkdownEditorLoadingFallback() {
  return (
    <Box
      sx={{
        minHeight: '55vh',
        border: 1,
        borderColor: 'kanap.border.default',
        borderRadius: '8px',
        bgcolor: 'kanap.bg.composer',
        display: 'grid',
        placeItems: 'center',
      }}
    >
      <CircularProgress size={24} />
    </Box>
  );
}

/** Out of the text, the keyboard is on the first action of the page: Tab goes on from there, Escape leaves the page. */
function focusHeader() {
  // On the next turn: Escape first drops the focus of a button (`useBlurPointerOpenedTriggerOnEscape`).
  window.setTimeout(() => {
    const action = document.querySelector<HTMLElement>('[data-workspace-shell] header button:not(:disabled)');
    if (action) action.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  });
}

/** What was typed goes on the text that took the place of the one on screen, or nothing was. */
type Change = { typed: boolean };

/** Beside the text, for the time to read it: nothing of the text moves for it. */
function ChangeNotice({ change, onClose }: { change: Change; onClose: () => void }) {
  const { t } = useTranslation(['knowledge', 'common']);
  React.useEffect(() => {
    const timer = window.setTimeout(onClose, CHANGE_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [change, onClose]);
  return (
    <Box sx={{ position: 'sticky', bottom: '16px', zIndex: 2, mt: '12px', display: 'flex', justifyContent: 'flex-end', pointerEvents: 'none' }}>
      <Alert severity="info" onClose={onClose} closeText={t('common:buttons.close')} sx={{ maxWidth: 420, pointerEvents: 'auto', boxShadow: 2 }}>
        {t(change.typed ? 'workspace.messages.textMerged' : 'workspace.messages.textRefreshed')}
      </Alert>
    </Box>
  );
}

/** The new document has no library it may be written in: its title says so. */
const NO_DESTINATION_LIBRARY = new Error('No destination library');

/** The document on screen: the address the API knows it by, and every address that leads to it. */
type ShownDocument = { page: number; address: string; addresses: string[]; becomes: string | null };

function shownAt(shown: ShownDocument, asked: string): ShownDocument {
  if (shown.addresses.includes(asked)) return shown;
  if (shown.becomes === asked) return { ...shown, address: asked, addresses: [asked], becomes: null };
  return { page: shown.page + 1, address: asked, addresses: [asked], becomes: null };
}

/**
 * One page per document: what is still on its way for the one left (a save, a lock, a decision)
 * never reaches the next one. The new page becomes the document it creates, and a document keeps
 * its page from one tab to another and from its id to its reference.
 */
export default function KnowledgeWorkspacePage() {
  const { pathname } = useLocation();
  const params = useParams();
  const isNew = pathname === '/knowledge/new' || pathname.startsWith('/knowledge/new/');
  const asked = isNew ? 'new' : String(params.id || '');
  const [stored, setShown] = React.useState<ShownDocument>({ page: 0, address: asked, addresses: [asked], becomes: null });
  const shown = shownAt(stored, asked);
  if (shown !== stored) setShown(shown);
  const onBecomes = React.useCallback((address: string) => setShown((current) => ({ ...current, becomes: address })), []);
  const onAddresses = React.useCallback((addresses: string[]) => setShown((current) => (
    { ...current, addresses: Array.from(new Set([...current.addresses, ...addresses])) }
  )), []);
  return <DocumentPage key={shown.page} id={shown.address} tab={params.tab} onBecomes={onBecomes} onAddresses={onAddresses} />;
}

type DocumentPageProps = {
  /** The address the API knows the document by, `new` for one still to create. */
  id: string;
  tab?: string;
  /** The new page goes on as the document created, at this address. */
  onBecomes: (address: string) => void;
  /** Other addresses of the document shown. */
  onAddresses: (addresses: string[]) => void;
};

function DocumentPage({ id, tab, onBecomes, onAddresses }: DocumentPageProps) {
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
  const inlineImageTenantSlug = resolveInlineImageTenantSlug(tenantSlug, window.location.hostname);
  const isCreate = id === 'new';
  const searchParams = React.useMemo(() => new URLSearchParams(location.search), [location.search]);
  const requestedLibrarySlug = searchParams.get('library') || '';
  const templateDocumentIdParam = searchParams.get('template_document_id') || null;
  const createFolderIdParam = searchParams.get('folder_id') || null;
  const createRelationSelections = React.useMemo(
    () => buildCreateRelationSelections(searchParams),
    [searchParams],
  );

  const [form, setForm] = React.useState<DocumentForm>(() => ({
    ...formOf(documentReadOf(null)),
    folder_id: createFolderIdParam,
    template_document_id: templateDocumentIdParam,
  }));
  // The form as it is now: a save that starts as another write answers does not wait for a render.
  const formRef = React.useRef(form);
  const updateForm = React.useCallback((change: (current: DocumentForm) => DocumentForm) => {
    formRef.current = change(formRef.current);
    setForm(formRef.current);
  }, []);
  const [hydrated, setHydrated] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // The document changed elsewhere and took the place of the text the person was in.
  const [changedElsewhere, setChangedElsewhere] = React.useState<Change | null>(null);
  const forgetChange = React.useCallback(() => setChangedElsewhere(null), []);
  const [commentText, setCommentText] = React.useState('');
  // The note of a review decision: kept here, so closing the panel loses nothing of it.
  const [decisionNote, setDecisionNote] = React.useState('');
  const [relationsError, setRelationsError] = React.useState<string | null>(null);
  const [classificationError, setClassificationError] = React.useState<string | null>(null);
  const [contributorsError, setContributorsError] = React.useState<string | null>(null);
  // A write of the whole document is on its way. While its text is being replaced, nothing is typed.
  const [writing, setWriting] = React.useState<'publish' | 'replace' | null>(null);
  const textHeld = writing === 'replace';
  const [reviewDialogOpen, setReviewDialogOpen] = React.useState(false);
  const [reviewRefusal, setReviewRefusal] = React.useState<string | null>(null);
  const canManageDocumentGlobal = hasLevel('knowledge', 'member');
  const [contentFocusNonce, setContentFocusNonce] = React.useState(0);
  // Which text the editor was opened on: another one opens a new editor, and what the former one
  // still reports until then is not a change of it.
  const [contentResetNonce, setContentResetNonce] = React.useState(0);
  const shownTextRef = React.useRef(0);
  const [typing] = React.useState(createTyping);
  /** `keepTyping`: what was typed in the former text goes on the new one. */
  const replaceForm = React.useCallback((next: DocumentForm, { keepTyping = false } = {}) => {
    if (!keepTyping) typing.clear();
    if (next.content_markdown !== formRef.current.content_markdown) {
      typing.hold();
      shownTextRef.current += 1;
      setContentResetNonce(shownTextRef.current);
      // The cursor asked for in the former text is not for this one.
      setContentFocusNonce(0);
    }
    updateForm(() => next);
  }, [typing, updateForm]);
  // An imported text is not saved yet.
  const replacesTextRef = React.useRef(false);
  const trackedRecentDocumentIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!isCreate) return;
    updateForm((prev) => (prev.folder_id === createFolderIdParam ? prev : { ...prev, folder_id: createFolderIdParam }));
  }, [createFolderIdParam, isCreate, updateForm]);

  // Fetch template document content when creating from a template
  const { data: templateDoc, status: templateStatus } = useQuery({
    queryKey: ['knowledge', templateDocumentIdParam],
    queryFn: async () => (await api.get(`/knowledge/${templateDocumentIdParam}`)).data,
    enabled: isCreate && !!templateDocumentIdParam,
  });

  React.useEffect(() => {
    if (!isCreate || !templateDoc) return;
    updateForm((prev) => ({
      ...prev,
      content_markdown: prev.content_markdown || normalizeMarkdownForRichTextEditor(templateDoc.content_markdown || ''),
      template_document_id: templateDoc.id || templateDocumentIdParam || null,
      template_document_title: templateDoc.title || '',
      template_document_type_id: templateDoc.template_document_type_id || templateDoc.document_type_id || null,
      document_type_id: templateDoc.document_type_id || prev.document_type_id || null,
    }));
  }, [isCreate, templateDoc, templateDocumentIdParam, updateForm]);

  // Data queries
  const documentKey = React.useMemo(() => ['knowledge', id], [id]);
  const heldByAnother = (doc: any): DocumentLockHolder | null => {
    const holder = lockHolderOf(doc?.edit_lock);
    return holder && holder.holder_user_id !== profile?.id ? holder : null;
  };
  const { data: doc, isLoading, error: documentLoadError, refetch } = useQuery({
    queryKey: documentKey,
    queryFn: async () => (await api.get(`/knowledge/${id}`)).data,
    enabled: !isCreate,
    // A 400, 404 or 403 is a final answer: retrying only delays the "not found" screen.
    retry: (failureCount, err) => classifyKnowledgeLoadError(err) === 'failure' && failureCount < 2,
  });
  const loadErrorKind = isCreate ? null : classifyKnowledgeLoadError(documentLoadError);
  const documentAccessDenied = loadErrorKind === 'access';
  // A document already on screen stays there when reading it again fails.
  const documentLoadErrorKind = documentAccessDenied || !doc ? loadErrorKind : null;

  // A document the viewer may not read must leave no trace on screen or in the
  // cache: its detail, versions and activities are dropped when its page is left.
  const accessDeniedRef = React.useRef(false);
  accessDeniedRef.current = documentAccessDenied;
  const dropCachedDocument = React.useCallback(() => {
    for (const name of ['knowledge', 'knowledge-versions', 'knowledge-activities']) qc.removeQueries({ queryKey: [name, id] });
  }, [id, qc]);
  React.useEffect(() => () => { if (accessDeniedRef.current) dropCachedDocument(); }, [dropCachedDocument]);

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
    updateForm((prev) => {
      if (prev.document_type_id) return prev;
      return { ...prev, document_type_id: defaultDocumentTypeId };
    });
  }, [defaultDocumentTypeId, isCreate, updateForm]);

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

  const tabs = [
    { key: 'document', label: t('shared.document') },
    // Without a family the person reads, there is nothing to say about the links.
    ...(readableRelationKeysOf(doc?.relations).length > 0 ? [{ key: 'relations', label: t('portfolio:labels.relations'), disabled: isCreate }] : []),
    { key: 'comments', label: t('sidebar.tabs.comments'), disabled: isCreate },
    ...(isCreate ? [] : [{ key: RECORD_HISTORY_TAB_KEY, label: t('sidebar.tabs.history') }]),
  ];
  const activeTab = !isCreate && tabs.some(({ key }) => key === tab) ? String(tab) : 'document';
  const documentPath = doc?.item_number ? `/knowledge/DOC-${doc.item_number}` : `/knowledge/${id}`;
  // The tab is in the address: the way back from a linked record leads to it.
  const showTab = (key: string) => {
    if (activeTab === 'document' && textRef.current) readingAtRef.current = pageScrollerOf(textRef.current).scrollTop;
    navigate(`${documentPath}${key === 'document' ? '' : `/${key}`}${location.search}`);
  };
  // The tabs share the scroll of the page: another one opens at its top, and the text comes back
  // where it was being read.
  const textRef = React.useRef<HTMLDivElement>(null);
  const readingAtRef = React.useRef(0);
  React.useLayoutEffect(() => {
    if (textRef.current) pageScrollerOf(textRef.current).scrollTop = activeTab === 'document' ? readingAtRef.current : 0;
  }, [activeTab]);

  // The folders of the breadcrumb. The panel reads the same tree for its choice.
  const { data: folderTree } = useKnowledgeFolderTree(workspaceLibraryId, !!form.folder_id);
  // What the open properties panel has read: the names of the people a save puts on the document.
  // The History tab reads them for the authors of the automatic versions.
  const contributorOptions = useKnowledgeContributorOptions(
    activeTab === RECORD_HISTORY_TAB_KEY && !!versions?.some((version: any) => version.version_number == null),
  );

  // The writing: the form (text, title and the properties of the document itself) goes under the lock,
  // each of the other families by its own route.
  const updateDocumentCache = React.useCallback(
    (updater: (current: any) => any) => qc.setQueryData(documentKey, (current: any) => (current ? updater(current) : current)),
    [documentKey, qc],
  );

  /** The document was written: its versions, activities and history are read again where they show. */
  const refreshTrails = React.useCallback(() => Promise.all([
    qc.invalidateQueries({ queryKey: ['knowledge-versions', id] }),
    qc.invalidateQueries({ queryKey: ['knowledge-activities', id] }),
    qc.invalidateQueries({ queryKey: recordHistoryQueryKey('documents', String(qc.getQueryData<any>(documentKey)?.id)) }),
  ]), [documentKey, id, qc]);

  /** Another person writes: the page says who, and reads the document until it is free. */
  const showHolder = (holder: DocumentLockHolder) => {
    // A reading still on its way may date from before the lock.
    void qc.cancelQueries({ queryKey: documentKey, exact: true });
    updateDocumentCache((current) => ({ ...current, edit_lock: holder }));
    return qc.getQueryData<any>(documentKey);
  };

  const lockedMessage = (holder: DocumentLockHolder) => t('workspace.messages.lockedByUser', { user: holder.holder_name });
  const saveErrorMessage = (e: any, fallback = t('workspace.messages.saveFailed')) => {
    const holder = lockHolderIn(e);
    if (holder) return lockedMessage(holder);
    // A lock refused with no holder is told in the server's words, which name a token.
    return [410, 423].includes(Number(e?.response?.status)) ? fallback : getDocumentSaveErrorMessage(e, t, fallback);
  };

  const refuseFamily = (show: (message: string) => void, fallback: string) => (e: unknown) => {
    const holder = lockHolderIn(e);
    if (holder) {
      showHolder(holder);
      return;
    }
    show(getApiErrorMessage(e, t, fallback));
    // It may no longer be written: the page shows what it is now.
    void refetch();
  };

  const links = useFamilySave<LinkChange[]>({
    send: async (changes) => {
      for (const { family, record, linked } of changes) {
        const url = `/knowledge/${id}/relations/${family}/items/${record.id}`;
        await (linked ? api.post(url) : api.delete(url));
      }
      updateDocumentCache((current) => {
        const next = applyLinks(relationSelectionsOf(current.relations), changes);
        const written = new Set(changes.map(({ family }) => family));
        return {
          ...current,
          relations: {
            ...current.relations,
            ...Object.fromEntries([...written].map((key) => [key, next[key].map((row) => ({ id: row.id, name: row.label }))])),
          },
        };
      });
      setRelationsError(null);
    },
    onRefused: refuseFamily(setRelationsError, t('workspace.messages.saveRelationsFailed')),
  });
  const relationSelections = React.useMemo(
    () => (isCreate ? createRelationSelections : applyLinks(relationSelectionsOf(doc?.relations), links.value ?? [])),
    [createRelationSelections, doc?.relations, isCreate, links.value],
  );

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

  const people = useFamilySave<ContributorAssignments>({
    send: async (assignments) => {
      const contributors = buildContributorCacheValue(assignments);
      await api.post(`/knowledge/${id}/contributors/bulk-replace`, {
        contributors: contributors.map(({ user_id, role, is_primary }) => ({ user_id, role, is_primary })),
      });
      updateDocumentCache((current) => ({ ...current, contributors }));
      setContributorsError(null);
    },
    onRefused: refuseFamily(setContributorsError, t('workspace.messages.saveContributorsFailed')),
  });
  const contributorAssignments = React.useMemo(() => people.value ?? contributorAssignmentsOf(doc), [doc, people.value]);

  const classification = useFamilySave<ClassificationRow[]>({
    send: async (rows) => {
      const classifications = rows.filter((row) => !!row.category_id);
      if (JSON.stringify(classifications) === JSON.stringify(classificationRowsOf(qc.getQueryData<any>(documentKey)))) return;
      await api.post(`/knowledge/${id}/classifications/bulk-replace`, { classifications });
      updateDocumentCache((current) => ({ ...current, classifications }));
      setClassificationError(null);
    },
    onRefused: refuseFamily(setClassificationError, t('workspace.messages.saveClassificationsFailed')),
  });
  const classificationRows = React.useMemo(() => classification.value ?? classificationRowsOf(doc), [classification.value, doc]);
  const changeClassification = (rows: ClassificationRow[]) => (
    classification.change(rows, { incomplete: rows.some((row) => !row.category_id) })
  );

  const families = [links, people, classification];
  const session = useWritingSession({
    address: id,
    changes: (read) => {
      giveNestedText();
      const { status, folder_id, document_type_id, template_document_id, ...sent } = formRef.current;
      const text = { title: sent.title, summary: sent.summary, content_markdown: normalizeMarkdownForRichTextEditor(sent.content_markdown) };
      const textChanged = !sameText(text, read.typed);
      if (!textChanged && PROPERTY_FIELDS.every((field) => formRef.current[field] === read.properties[field])) return null;
      return {
        body: {
          // Only what the person changed: the text of a published document sent again as it was could
          // open a draft, and its status take back a publication on its way.
          ...(textChanged ? text : {}),
          ...(status === read.properties.status ? {} : { status }),
          folder_id,
          document_type_id,
          template_document_id,
          save_mode: 'autosave',
          ...(textChanged && replacesTextRef.current ? { replaces_text: true } : {}),
        },
        text,
      };
    },
    onRead: async (next, before) => {
      if (!next) return;
      // A property the person did not change follows the document: sent back as it was, the status
      // would take a publication back.
      const { properties } = documentReadOf(next);
      updateForm((prev) => ({
        ...prev,
        ...Object.fromEntries(PROPERTY_FIELDS.filter((field) => prev[field] === before.properties[field]).map((field) => [field, properties[field]])),
      }));
      // It takes the place of a reading still on its way too.
      await qc.cancelQueries({ queryKey: documentKey, exact: true });
      updateDocumentCache(() => next);
    },
    onSafe: typing.clear,
    beforeReplaced: typing.composed,
    onReplaced: (next, changed, before) => {
      replacesTextRef.current = false;
      const read = session.lastRead();
      const shown = formOf(read);
      const typed = formRef.current;
      setError(null);
      if (changed) {
        giveNestedText();
        // What the person changed stays, on the document as it is now. Its status aside, which
        // decides who reads a text they have not seen yet.
        for (const field of ['title', 'summary'] as const) shown[field] = carryTyping(before.typed[field], typed[field], shown[field]);
        Object.assign(shown, Object.fromEntries(PROPERTY_FIELDS
          .filter((field) => field !== 'status' && typed[field] !== before.properties[field])
          .map((field) => [field, typed[field]])));
        // Only its title or its summary changed: its text goes on as it is being typed.
        if (read.text.content_markdown === before.text.content_markdown) {
          shown.content_markdown = formRef.current.content_markdown;
          typing.clear();
        }
      }
      const isTyped = changed && !isTextClosed(shown.status)
        && (typing.hasTyped() || !sameText(shown, read.typed));
      replaceForm(shown, { keepTyping: changed });
      updateDocumentCache(() => next);
      setChangedElsewhere(changed ? { typed: isTyped } : null);
      if (JSON.stringify(shown) !== JSON.stringify(formOf(read))) session.modified();
    },
    onHeld: (holder) => {
      setError(null);
      return showHolder(holder);
    },
    onWritten: () => {
      setError(null);
      replacesTextRef.current = false;
      void refreshTrails();
    },
    onSaveFailed: (e: any) => setError(getApiErrorCode(e) === 'document_revision_conflict'
      ? t('workspace.messages.changedWhileWriting')
      : saveErrorMessage(e)),
    typed: typing.settled,
    pending: () => session.unsaved() || typing.isHeld() || families.some((family) => family.isBusy()),
    flush: async () => {
      let refusal: { error: unknown } | null = null;
      for (const part of [session, ...families]) {
        await part.flush().catch((e) => { refusal ??= { error: e }; });
      }
      if (refusal) throw (refusal as { error: unknown }).error;
    },
    onReturn: () => refresh(),
    onLeftUnsaved: (e) => notify({
      tone: 'info',
      message: t('workspace.messages.leftUnsaved', { document: doc?.item_ref || form.title, reason: saveErrorMessage(e) }),
    }),
  });
  const { flushAll, pending } = session;
  // One state for the page: what is on its way first, then what did not go.
  const saveStatus = (['saving', 'error', 'pending', 'saved'] as const)
    .find((status) => [session, ...families].some((part) => part.status === status)) ?? 'idle';

  // The document as read takes the form, before anything of it shows.
  if (doc && !isCreate && !hydrated) {
    setHydrated(true);
    session.noteRead(doc);
    formRef.current = formOf(session.lastRead());
    setForm(formRef.current);
  }
  React.useEffect(() => {
    if (!doc || isCreate || session.unsaved()) return;
    session.noteRead(doc);
    const next = formOf(session.lastRead());
    if (next.content_markdown !== formRef.current.content_markdown && textRef.current?.contains(document.activeElement)) setChangedElsewhere({ typed: false });
    replaceForm(next);
  }, [doc, isCreate, replaceForm, session.lastRead, session.noteRead, session.unsaved]);

  /** Nothing of the document is being written: it may be read again. */
  const mayRefresh = () => !isCreate && session.atRest() && !pending();
  /** Reads the document again, so that writing starts on its last text. */
  const refresh = () => {
    if (mayRefresh()) void refetch({ cancelRefetch: false });
  };
  // On screen, the page follows the document: it asks for its revisions and its lock, and reads it
  // again once one of them moved.
  const watch = async () => {
    const shown = qc.getQueryData<any>(documentKey);
    // While another person writes, a text kept from before waits for them to be done.
    const mayFollow = () => mayRefresh() || (!!heldByAnother(shown) && !isCreate);
    if (!shown || document.visibilityState === 'hidden' || !mayFollow()) return;
    const tell = (state: any, draftRevision: unknown) => (
      JSON.stringify([Number(state?.revision), draftRevision ?? null, heldByAnother(state)?.holder_user_id ?? null])
    );
    try {
      const { data } = await api.get(`/knowledge/${id}/state`);
      if (tell(data, data?.draft_revision) === tell(shown, shown.draft?.revision)) return;
    } catch (e) {
      // It may no longer be read: the page says so. Any other failure waits for the next time.
      if (classifyKnowledgeLoadError(e) !== 'access') return;
    }
    if (qc.getQueryData(documentKey) !== shown || !mayFollow()) return;
    await refetch({ cancelRefetch: false });
    await refreshTrails();
  };
  const watchRef = React.useRef(watch);
  watchRef.current = watch;
  React.useEffect(() => {
    if (isCreate) return undefined;
    const timer = window.setInterval(() => { void watchRef.current(); }, WATCH_MS);
    return () => window.clearInterval(timer);
  }, [isCreate]);

  // The document has one address, its reference; its page stays the same.
  React.useEffect(() => {
    if (isCreate || !doc?.item_number) return;
    onAddresses([String(doc.id), `DOC-${doc.item_number}`]);
    if (!/^[0-9a-f]{8}-/i.test(id)) return;
    navigate(`/knowledge/DOC-${doc.item_number}${tab ? `/${tab}` : ''}${location.search}`, { replace: true });
    // Once, as the document is read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, doc?.item_number, isCreate]);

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
  const contentHasText = !!form.content_markdown.trim();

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

  const { modified } = session;
  const modifyForm = React.useCallback((change: (current: DocumentForm) => DocumentForm) => {
    updateForm(change);
    // The new page writes nothing before its title is given.
    if (isCreate) return;
    modified();
  }, [isCreate, modified, updateForm]);

  const handleFormChange = React.useCallback((field: string, value: any) => modifyForm((prev) => {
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
    }
    return next;
  }), [modifyForm]);

  const handleContentMarkdownChange = React.useCallback((value: string) => {
    if (contentResetNonce !== shownTextRef.current || value === formRef.current.content_markdown) return;
    modifyForm((prev) => ({ ...prev, content_markdown: value }));
  }, [contentResetNonce, modifyForm]);

  /** Typed in a cell or in a note: the text itself comes with the save. */
  const handleTyping = React.useCallback(() => {
    if (contentResetNonce === shownTextRef.current) modifyForm((prev) => prev);
  }, [contentResetNonce, modifyForm]);

  const getCurrentContentMarkdown = React.useCallback(
    () => normalizeMarkdownForRichTextEditor(formRef.current.content_markdown),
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

  // What is pending is saved first, and nothing is typed until the new text is there: the server
  // keeps the text it replaces.
  const handleDocumentImport = async (file: File): Promise<ImportDocumentResult> => {
    setWriting('replace');
    try {
      await flushAll();
      return await session.underLock((headers) => importMarkdownDocument(`/knowledge/${id}/import`, file, { headers }));
    } finally {
      setWriting(null);
    }
  };
  const handleDocumentImported = (result: ImportDocumentResult) => {
    setError(null);
    replacesTextRef.current = true;
    replaceForm({ ...formRef.current, content_markdown: result.markdown });
    modifyForm((prev) => prev);
    void flushAll().catch(() => undefined);
    window.setTimeout(() => setContentFocusNonce((prev) => prev + 1), 0);
  };

  // A decision is about the text read: it carries its revisions, and a text that changed since is
  // read again before the person decides.
  const decisionMutation = useMutation({
    mutationFn: async (action: 'approve' | 'request-changes') => {
      const { revision, draft_revision } = session.lastRead();
      await api.post(`/knowledge/${id}/workflow/${action}`, { comment: decisionNote.trim() || undefined, revision, draft_revision });
    },
    onSuccess: async () => {
      setError(null);
      setDecisionNote('');
      await refetch();
      await refreshTrails();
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
      await refetch();
      await refreshTrails();
    },
    onError: (e: any) => {
      setError(getApiErrorMessage(e, t, t('workspace.messages.cancelReviewFailed')));
    },
  });

  // The other writes of the document's text: its publication, a review, a version restored, the draft
  // dropped. What is pending goes first, and a refusal stops there.
  const writeDocument = async (
    kind: 'publish' | 'replace',
    failure: string,
    send: SendDocument,
    { locked = false, refuse = setError as (message: string) => void } = {},
  ): Promise<boolean> => {
    if (writing) return false;
    setWriting(kind);
    const shown = typing.isReplacing() ? null : shownTextRef.current;
    try {
      await flushAll();
      // Another text came on screen meanwhile, which the person has not read: the page says so.
      if (shownTextRef.current !== shown) return false;
      await session.write(send, { locked }).catch((e) => {
        if (!isRefusalShown(e)) refuse(saveErrorMessage(e, failure));
        throw e;
      });
      return true;
    } catch {
      return false;
    } finally {
      setWriting(null);
    }
  };

  // The person may go on typing: what comes after is the next draft.
  const publish = () => writeDocument('publish', t('workspace.messages.publishFailed'), ({ revision, draft_revision }) => (
    api.post(`/knowledge/${id}/publish`, { revision, draft_revision })
  ));
  const publishRef = React.useRef(publish);
  publishRef.current = publish;

  const revertTo = (version: number | string) => writeDocument('replace', t('workspace.messages.saveFailed'), (_read, headers) => (
    api.post(`/knowledge/${id}/revert/${version}`, null, { headers })
  ), { locked: true });

  const backToPublished = async () => {
    const confirmed = await dialogs.confirm({
      title: t('workspace.actions.backToPublished'),
      message: t('workspace.messages.backToPublishedConfirm'),
      confirmLabel: t('workspace.actions.backToPublished'),
    });
    if (!confirmed || session.isLeft()) return;
    const done = await writeDocument('replace', t('workspace.messages.backToPublishedFailed'), ({ draft_revision }) => (
      api.delete(`/knowledge/${id}/draft`, { data: { draft_revision } })
    ));
    if (done) notify({ message: t('workspace.messages.backToPublishedDone') });
  };

  // Its own refusal shows in the window; a save refused before it, on the page.
  const requestReview = async (asked: ReviewPeople) => {
    setReviewRefusal(null);
    let refused = false;
    await writeDocument('replace', t('workspace.messages.requestReviewFailed'), async ({ revision, draft_revision }) => {
      const answer = await api.post(`/knowledge/${id}/workflow/request`, { revision, draft_revision, ...asked });
      // The server gave the lock back.
      session.forgetLock();
      return answer;
    }, {
      refuse: (message) => {
        refused = true;
        setReviewRefusal(message);
      },
    });
    if (!refused) setReviewDialogOpen(false);
  };

  // The ways out the page holds: what is pending goes first, and a refusal keeps the page open with
  // its message. The session sees to the others, and to the lock.
  const leavingRef = React.useRef(false);
  const leave = async (go: () => void) => {
    if (!pending()) {
      go();
      return;
    }
    if (leavingRef.current) return;
    leavingRef.current = true;
    try {
      await flushAll();
      if (!session.isLeft()) go();
    } catch {
      // Said where it was refused.
    } finally {
      leavingRef.current = false;
    }
  };
  const leaveTo = (to: string) => { void leave(() => navigate(to)); };
  const leaveToRef = React.useRef(leaveTo);
  leaveToRef.current = leaveTo;
  /** A link of the page: a plain click leaves as above, any other (a new tab) stays the browser's. */
  const followLink = React.useCallback((event: React.MouseEvent, to: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    leaveToRef.current(to);
  }, []);

  // The ways out of the application (its menu, the end of the session) wait for the save and for the
  // lock, which could not be given back once signed out. A refusal holds them, with its message.
  useLeaveGuard(() => !isCreate && (session.isOpen() || pending()), async () => {
    await flushAll();
    await session.giveBack();
    return true;
  });

  const showTabRef = React.useRef(showTab);
  showTabRef.current = showTab;
  const openHistory = React.useCallback(() => showTabRef.current(RECORD_HISTORY_TAB_KEY), []);

  const saveNow = () => {
    leaveTitleField();
    void flushAll().catch(() => undefined);
  };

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
  // type, the folder, the relations of the address, the person as owner), then the page goes on as
  // that document.
  const titleCreation = useTitleCreation<{ id: string; item_ref?: string; item_number?: number }>({
    isCreate,
    requiredMessage: t('common:creation.titleRequired'),
    ready: createDefaultsReady,
    post: async (value) => {
      if (!workspaceLibraryId || !activeCreateLibrary?.can_write) throw NO_DESTINATION_LIBRARY;
      const payload = {
        title: value,
        summary: form.summary,
        content_markdown: normalizeMarkdownForRichTextEditor(form.content_markdown || templateDoc?.content_markdown || ''),
        status: form.status,
        folder_id: form.folder_id || null,
        library_id: workspaceLibraryId,
        document_type_id: form.document_type_id || templateDoc?.document_type_id || defaultDocumentTypeId || null,
        template_document_id: form.template_document_id || null,
        relations: Object.fromEntries(RELATION_KEYS.map((key) => [key, relationSelections[key].map(({ id: recordId }) => recordId)])),
        ...(profile?.id ? { owner_user_id: profile.id } : {}),
      };
      return (await api.post('/knowledge', payload)).data || {};
    },
    onCreated: async (created, token, stillHere) => {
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
      onBecomes(itemRef);
      navigate(`/knowledge/${itemRef}?${sp.toString()}`, { replace: true });
    },
    errorMessage: (err) => (err === NO_DESTINATION_LIBRARY
      ? t('workspace.messages.noDestinationLibrary')
      : getDocumentSaveErrorMessage(err, t, t('workspace.messages.saveFailed'))),
    onStart: () => setError(null),
  });

  // Create on the new page, where the title is the only field; Done on the document being created:
  // what is pending is saved, then the document is kept and closed.
  const createAction = () => {
    if (isCreate) titleCreation.create();
    else void leave(() => creation.finishCreation());
  };

  // Cancel: the new page is left; the document being created is deleted (its lock goes with it),
  // after a confirmation when more than its title was given, counted once what is pending is saved.
  const cancelAction = async () => {
    if (isCreate) {
      navigate(creationReturn);
      return;
    }
    // Cancelled all the same: what could not be saved goes with the document.
    await flushAll().catch(() => undefined);
    session.abandon(true);
    if (!(await creation.cancelCreation())) session.abandon(false);
  };

  // A code block keeps its keys from the page: the text brings it this one.
  const saveFromTextRef = React.useRef(saveNow);
  saveFromTextRef.current = creation.beingCreated ? createAction : saveNow;
  const saveFromText = React.useCallback(() => saveFromTextRef.current(), []);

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
  /** To draft, or back to published, a document takes the text of its unpublished changes: its readers see it from then on. */
  const changeStatus = async (value: string) => {
    giveNestedText();
    const { status, ...text } = formRef.current;
    if ((value === 'draft' || value === 'published') && value !== status && (doc?.draft || !sameText(text, session.lastRead().typed))) {
      const confirmed = await dialogs.confirm({
        title: t('workspace.messages.showChangesTitle'),
        message: t('workspace.messages.showChangesConfirm'),
        confirmLabel: t('workspace.messages.showChangesAction'),
      });
      if (!confirmed || session.isLeft()) return;
    }
    handleFormChange('status', value);
  };
  const changeStatusRef = React.useRef(changeStatus);
  changeStatusRef.current = changeStatus;
  const handlePropertyChange = React.useCallback((field: string, value: any) => {
    if (field !== 'status') handleFormChange(field, value);
    else if (value === 'published' && isUnpublished) void publishRef.current();
    else void changeStatusRef.current(value);
  }, [handleFormChange, isUnpublished]);

  const isManagedIntegratedDocument = !isCreate && !!doc?.is_managed_integrated_document;
  const workflowActive = !!doc?.workflow?.is_active;
  const canWriteLibrary = isCreate ? !!activeCreateLibrary?.can_write : !!doc?.can_write;
  const canManageDocument = canManageDocumentGlobal && canWriteLibrary;
  const holder = heldByAnother(doc);
  /** The person may write the document as it stands; the lock is taken once they do. */
  const mayWrite = !isCreate && !!doc && canManageDocument && !workflowActive && !holder;
  const mayWriteText = mayWrite && !isTextClosed(form.status);
  const canEditText = isCreate ? canManageDocument : mayWriteText;
  const canEdit = (isCreate ? canManageDocument : mayWrite) && !textHeld;
  useTextPlace(textRef, `${contentResetNonce}:${canEditText}`, typing, session.isSafe);

  const { resume } = session;
  React.useEffect(() => {
    // What a lost lock kept on screen goes once the document is free again.
    if (mayWrite) resume();
    // Asked before the document was held, the cursor does not come once it is free.
    else setContentFocusNonce(0);
  }, [mayWrite, resume]);

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress size={30} />
      </Box>
    );
  }

  if (documentLoadErrorKind) {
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
          <Button variant="action" size="small" onClick={() => { dropCachedDocument(); navigate('/knowledge'); }}>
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
  const isValidatedCurrentRevision = !!doc?.is_validated_current_revision;
  const validatedAtLabel = formatShortInstantDate(doc?.validated_at, locale) || null;
  const mayChangeDraft = mayWrite && !creation.beingCreated && !isManagedIntegratedDocument;
  const offersReview = mayChangeDraft && mayWriteText;
  const offersPublish = offersReview && (isUnpublished || !!doc?.draft);
  const showReadOnlyAccessNotice = (!isCreate && !canManageDocument) || (isCreate && !!activeCreateLibrary && !canManageDocument);

  const exportTitle = String(form.title || doc?.item_ref || 'knowledge-document');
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
    holder && <Alert key="lock" severity="info">{lockedMessage(holder)}</Alert>,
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
          {mayWriteText && (
            <ImportButton
              buttonVariant="action"
              onImportFile={handleDocumentImport}
              onImported={handleDocumentImported}
              onError={(e) => { if (!isRefusalShown(e)) setError(saveErrorMessage(e, t('workspace.messages.importFailed'))); }}
              hasContent={contentHasText}
              disabled={!!writing}
            />
          )}
          {/* A new document has nothing to export until its template gives it a text. */}
          {(!isCreate || contentHasText) && (
            <ExportButton
              buttonVariant="action"
              content={form.content_markdown}
              title={exportTitle}
              disabled={!contentHasText}
              getContent={getCurrentContentMarkdown}
            />
          )}
          {offersReview && (
            <Button
              variant="action"
              size="small"
              disabled={!!writing}
              onClick={() => { setReviewRefusal(null); setReviewDialogOpen(true); }}
            >
              {t('workspace.actions.requestReview')}
            </Button>
          )}
          {offersPublish && (
            <Button variant="action-primary" size="small" disabled={!!writing} onClick={() => { void publish(); }}>
              {t('workspace.actions.publish')}
            </Button>
          )}
          {!isCreate && workflowActive && canManageDocument && (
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
              busy={creation.cancelling || !!writing}
              writing={titleCreation.writing}
              onCreate={createAction}
              onCancel={() => { void cancelAction(); }}
            />
          )}
        </>
      )}
      backLabel={t('workspace.breadcrumbs.knowledge')}
      onBack={() => { if (isCreate) void cancelAction(); else leaveTo(listLeftUrl); }}
      isCreate={isCreate}
      saveStatus={isCreate ? undefined : saveStatus}
      onSaveShortcut={isCreate || creation.beingCreated ? undefined : saveNow}
      readOnly={showReadOnlyAccessNotice && !isManagedIntegratedDocument}
      title={isCreate ? '' : form.title}
      titleFallback={isCreate ? t('workspace.fields.titlePlaceholder') : t('workspace.values.untitled')}
      titleEditor={(
        <EditableTitle
          value={isCreate ? '' : form.title}
          fallback={isCreate ? t('workspace.fields.titlePlaceholder') : t('workspace.values.untitled')}
          canEdit={isCreate ? canManageDocumentGlobal : canEdit && canEditText && !isManagedIntegratedDocument}
          autoEdit={isCreate}
          emphasizeEmpty={isCreate}
          error={isCreate ? titleCreation.titleError : undefined}
          focusRequest={titleCreation.focusRequest}
          requiredMessage={isCreate || creation.beingCreated ? t('common:creation.titleRequired') : undefined}
          onDraftChange={isCreate ? titleCreation.onTitleDraftChange : undefined}
          onCancel={isCreate ? () => { void cancelAction(); } : undefined}
          onSave={(value) => {
            if (isCreate) {
              titleCreation.commit(value);
              return;
            }
            handleFormChange('title', value);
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
          {!!doc.draft && offersReview && (
            <MLink
              component="button"
              type="button"
              underline="hover"
              disabled={!!writing}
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
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={showTab}
      drawerStorageKey="kanap.knowledge.drawerOpen"
      properties={(
        <CreationFrame dimmed={isCreate}>
          <KnowledgePropertiesPanel
            doc={doc}
            form={propertiesForm}
            onChange={handlePropertyChange}
            isCreate={isCreate}
            canEdit={canEdit}
            libraryId={workspaceLibraryId}
            currentUserId={profile?.id || null}
            contributorAssignments={contributorAssignments}
            onContributorAssignmentsChange={people.change}
            classificationRows={classificationRows}
            onClassificationRowsChange={changeClassification}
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
        ref={textRef}
        hidden={activeTab !== 'document'}
        data-creation-description={canEditText ? '' : undefined}
        // The cursor enters the text, or goes elsewhere in it: it is read again, so that a change made
        // elsewhere comes before the next word.
        onClick={refresh}
        // Its own focus, and the one it moves as a text replaces another, are not the person's.
        onFocus={(event: React.FocusEvent<HTMLElement>) => {
          if (event.target !== event.currentTarget && !typing.isReplacing() && !event.currentTarget.contains(event.relatedTarget)) refresh();
        }}
        {...(textHeld ? { inert: '' } : {})}
      >
        <CreationFrame dimmed={isCreate}>
          <React.Suspense fallback={<MarkdownEditorLoadingFallback />}>
            <MarkdownEditor
              key={contentResetNonce}
              value={form.content_markdown}
              onChange={handleContentMarkdownChange}
              disabled={!canEditText}
              focusNonce={contentFocusNonce}
              onImageUpload={!isCreate ? uploadInlineImage : undefined}
              onImageUrlImport={!isCreate ? importInlineImageUrl : undefined}
              page
              onLeaveText={focusHeader}
              onTyping={handleTyping}
              onModSave={isCreate ? undefined : saveFromText}
              fullToolbar
              surface
            />
          </React.Suspense>
        </CreationFrame>
      </Box>
      {changedElsewhere && activeTab === 'document' && <ChangeNotice change={changedElsewhere} onClose={forgetChange} />}
      {activeTab === 'relations' && (
        <KnowledgeRelationsTab
          relationKeys={readableRelationKeysOf(doc?.relations)}
          relationSelections={relationSelections}
          onLink={(family, record, linked) => links.change([...(links.value ?? []), { family, record, linked }])}
          canEdit={canEdit && !isManagedIntegratedDocument}
          hint={isManagedIntegratedDocument ? t('sidebar.tooltips.managedRelations') : undefined}
          onFollowLink={followLink}
        />
      )}
      {activeTab === 'comments' && (
        <KnowledgeCommentsTab
          activities={activityList}
          canComment={canManageDocument && !holder}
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
          onRevertVersion={mayWriteText ? (version) => { void revertTo(version); } : undefined}
          reverting={!!writing}
        />
      )}
      {reviewDialogOpen && (
        <KnowledgeReviewRequestDialog
          documentPeople={{ reviewer_ids: contributorAssignments.reviewer_user_ids, approver_ids: contributorAssignments.approver_user_ids }}
          currentUserId={profile?.id || null}
          pending={textHeld}
          refusal={reviewRefusal}
          onRequest={(asked) => { void requestReview(asked); }}
          onClose={() => setReviewDialogOpen(false)}
        />
      )}
    </PortfolioDetailWorkspaceShell>
  );
}