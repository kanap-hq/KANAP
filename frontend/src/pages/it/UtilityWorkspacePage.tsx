import React from 'react';
import { Alert, Box, IconButton, LinearProgress, Stack } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { PropertyGroup, PropertyRow } from '../../components/design';
import ChangeTypeButton from '../../components/software/ChangeTypeButton';
import RecordDeleteButton from '../../components/workspace/RecordDeleteButton';
import RecordNotFound, { isNotFound } from '../../components/workspace/RecordNotFound';
import TextTooltip from '../../components/workspace/TextTooltip';
import { CreationActions, CreationPreview, useCreationReturn, useTitleCreation } from '../../components/workspace/creation';
import { armCreatedRecordFocus } from '../../components/workspace/creation/creationFieldFocus';
import { useUtilityItemNav } from '../../hooks/useModuleItemNav';
import { useRecordSaveStatus } from '../../hooks/useRecordSaveStatus';
import { useLocale } from '../../i18n/useLocale';
import { getApiErrorMessage, isDuplicateError } from '../../utils/apiErrorMessage';
import { movedSoftware, softwarePath, type SoftwareKind } from '../../utils/softwareKind';
import PortfolioDetailWorkspaceShell from '../portfolio/workspace/PortfolioDetailWorkspaceShell';
import { useRecentlyViewed } from '../workspace/hooks/useRecentlyViewed';
import KnownProductMatches from './components/KnownProductMatches';
import type { KnownProductChoice, KnownProductTarget, ProductRecord } from './components/knownProducts';
import { EditorField } from './components/TechnologyCreateDialog';
import TechnologyCatalogSuggestion from './workspace/TechnologyCatalogSuggestion';
import SoftwareIdentifiers from './workspace/SoftwareIdentifiers';
import { AutosaveText, SectionLabel, VersionsTable, type SoftwareRecord } from './workspace/TechnologyOverviewTab';
import TechnologyServersTab, { countServers, technologyServersKey, type TechnologyServerRow } from './workspace/TechnologyServersTab';
import TechnologyVersionMoves from './workspace/TechnologyVersionMoves';
import TechnologyVulnerabilitiesSection, { changesIdentifiers } from './workspace/TechnologyVulnerabilitiesSection';

export type UtilityDetail = SoftwareRecord & { reference: string; name: string; notes: string | null };
type UtilityPatch = Partial<Pick<UtilityDetail, 'name' | 'editor' | 'notes' | 'cpe_products' | 'cve_names'>>;

const LIST_PATH = '/it/utilities';
const EMPTY_UTILITY: UtilityDetail = { id: '', reference: '', name: '', editor: null, notes: null, versions: [], cpe_products: [], cve_names: [] };
const ignore = () => undefined;

function EditorProperty({ value, disabled, onSave }: { value: string | null; disabled: boolean; onSave: (value: string | null) => void }) {
  const { t } = useTranslation('it');
  const [editor, setEditor] = React.useState(value ?? '');
  React.useEffect(() => { setEditor(value ?? ''); }, [value]);
  return (
    <PropertyGroup>
      <PropertyRow label={t('workspace.technology.fields.editor')}>
        <EditorField
          value={editor}
          onChange={setEditor}
          onBlur={() => {
            const next = editor.trim() || null;
            if (next !== value) onSave(next);
          }}
          disabled={disabled}
          placeholder={t('workspace.technology.placeholders.editor')}
        />
      </PropertyRow>
    </PropertyGroup>
  );
}

function UtilityNotes({ value, disabled, onSave }: { value: string | null; disabled: boolean; onSave: (value: string | null) => void }) {
  const { t } = useTranslation('it');
  return (
    <Box data-creation-description={disabled ? undefined : ''}>
      <SectionLabel>{t('workspace.technology.fields.notes')}</SectionLabel>
      <AutosaveText
        value={value}
        onSave={onSave}
        disabled={disabled}
        multiline
        composer
        ariaLabel={t('workspace.technology.fields.notes')}
        placeholder={t('utilities.notesPlaceholder')}
      />
    </Box>
  );
}

/**
 * A utility: one page without tabs. Its versions, servers, vulnerabilities and identifiers are the
 * technologies' own parts, on the same routes; what a technology is governed by is not shown.
 */
export default function UtilityWorkspacePage() {
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { hasLevel } = useAuth();
  const routeId = String(useParams().id || '');
  const isCreate = routeId === 'new';
  const canManage = hasLevel('infrastructure', 'member');
  const canDelete = hasLevel('infrastructure', 'admin');
  const [error, setError] = React.useState<string | null>(null);
  const [titleError, setTitleError] = React.useState<string | null>(null);
  React.useEffect(() => {
    setError(null);
    setTitleError(null);
  }, [routeId]);
  const { status: saveStatus, track } = useRecordSaveStatus(routeId);

  // Once deleted, the utility is not read again while the page waits for the list.
  const [deletedId, setDeletedId] = React.useState<string | null>(null);
  // `technology…`: a write on a link, a version or an alert reads this record again with the technologies'.
  const queryKey = React.useMemo(() => ['technology-utility', routeId], [routeId]);
  const query = useQuery({
    queryKey,
    queryFn: async () => (await api.get<UtilityDetail>(`/utilities/${encodeURIComponent(routeId)}`)).data,
    enabled: !isCreate && !!routeId && !deletedId,
    placeholderData: (previous) => previous,
  });
  const utility = isCreate ? null : query.data ?? null;
  // The utility the address names, not the previous one kept on screen while the next one loads.
  const matchesRoute = !!utility && !query.isPlaceholderData;
  const id = utility?.id ?? '';
  const reference = utility?.reference || id;

  // The software changed kind since this address was kept: its page is elsewhere.
  const moved = movedSoftware(query.error);
  const movedTo = moved ? softwarePath(moved.kind, moved.reference) : null;
  React.useEffect(() => {
    if (movedTo) navigate(movedTo, { replace: true });
  }, [movedTo, navigate]);

  // An address by uuid becomes the reference, with the record already read.
  React.useEffect(() => {
    if (!utility || !matchesRoute || !utility.reference || routeId === utility.reference) return;
    queryClient.setQueryData(['technology-utility', utility.reference], utility);
    navigate(`${softwarePath('utility', utility.reference)}${location.search}${location.hash}`, { replace: true });
  }, [location.hash, location.search, matchesRoute, navigate, queryClient, routeId, utility]);

  const { addToRecent } = useRecentlyViewed();
  React.useEffect(() => {
    if (matchesRoute && utility?.id && utility.name) addToRecent('utility', utility.id, utility.name, utility.reference || undefined);
  }, [addToRecent, matchesRoute, utility?.id, utility?.name, utility?.reference]);

  // The query of the servers section: the delete says how many links go with the utility.
  const serversQuery = useQuery({
    queryKey: technologyServersKey(id),
    queryFn: async () => (await api.get<{ items: TechnologyServerRow[] }>(`/technologies/${id}/assets`)).data,
    enabled: !!id && !deletedId,
  });
  const servers = serversQuery.data ? countServers(serversQuery.data.items) : 0;

  const listPath = `${LIST_PATH}${location.search}`;
  const listParams = new URLSearchParams(location.search);
  const nav = useUtilityItemNav({ id, sort: listParams.get('sort'), q: listParams.get('q'), filters: listParams.get('filters'), enabled: !!id && !deletedId });
  const openNeighbour = (next: string | null) => { if (next) navigate(`${softwarePath('utility', next)}${location.search}`); };

  const setCache = (patch: Partial<UtilityDetail>) => {
    queryClient.setQueryData<UtilityDetail>(queryKey, (prev) => (prev ? { ...prev, ...patch } : prev));
  };
  // Edits are saved one after the other, each on the latest record.
  const saveQueue = React.useRef<Promise<void>>(Promise.resolve());
  const patchUtility = (patch: UtilityPatch): Promise<void> => {
    if (!id || !canManage) return Promise.resolve();
    setCache(patch);
    const run = saveQueue.current.then(async () => {
      setError(null);
      if (patch.name !== undefined) setTitleError(null);
      try {
        const res = await api.patch<UtilityDetail>(`/utilities/${id}`, patch);
        setCache(res.data);
        void queryClient.invalidateQueries({ predicate: ({ queryKey: [head] }) => head === 'utilities' || head === 'grid-filter-values' || (head === 'vulnerabilities' && changesIdentifiers(patch)) });
      } catch (err) {
        const message = isDuplicateError(err) ? t('utilities.nameTaken') : getApiErrorMessage(err, t, t('utilities.saveFailed'));
        if (patch.name !== undefined) setTitleError(message);
        else setError(message);
        await query.refetch();
        throw err;
      }
    });
    // A caller that ignores the promise still leaves the rejection handled. The next edit waits for this one.
    saveQueue.current = run.then(() => undefined, () => undefined);
    return track(run);
  };

  const creationReturn = useCreationReturn(listPath);
  const locale = useLocale();
  const [draft, setDraft] = React.useState('');
  React.useEffect(() => { if (isCreate) setDraft(''); }, [isCreate]);
  // The known product clicked under the title, for the write it starts; the name alone gives none.
  const product = React.useRef<KnownProductTarget | null>(null);
  const creation = useTitleCreation<Pick<UtilityDetail, 'id' | 'reference' | 'name'> & { linkedAs?: SoftwareKind }>({
    isCreate,
    requiredMessage: t('utilities.nameRequired'),
    post: async (name) => {
      const target = product.current;
      product.current = null;
      if (!target) return { creation_token: '', ...(await api.post<UtilityDetail>('/utilities', { name })).data };
      const { technology } = (await api.post<{ technology: ProductRecord }>('/utilities/from-product', { target, language: locale })).data;
      return { creation_token: '', ...technology, linkedAs: technology.kind };
    },
    onCreated: (created) => {
      // Someone recorded this product in the meantime, as a technology.
      if (created.linkedAs === 'technology') {
        navigate(softwarePath('technology', created.reference), { replace: true });
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ['utilities'], refetchType: 'none' });
      // Created from a product, it has versions and identifiers already: the page reads them.
      if (!created.linkedAs) queryClient.setQueryData<UtilityDetail>(['technology-utility', created.reference], { ...EMPTY_UTILITY, ...created });
      armCreatedRecordFocus();
      navigate(`${softwarePath('utility', created.reference)}${location.search}`, { replace: true });
    },
    errorMessage: (err) => (isDuplicateError(err) ? t('utilities.nameTaken') : getApiErrorMessage(err, t, t('utilities.createFailed'))),
  });
  const close = () => navigate(isCreate ? creationReturn : listPath);
  const pickProduct = (choice: KnownProductChoice) => {
    if (choice.record) {
      navigate(softwarePath(choice.record.kind, choice.record.reference));
      return;
    }
    product.current = choice.target;
    creation.commit(choice.name);
  };

  if (!isCreate && (!utility || query.isError)) {
    if (query.isError && !moved) {
      return (
        <RecordNotFound
          message={isNotFound(query.error) ? t('utilities.notFound') : t('common:messages.loadFailed')}
          listPath={listPath}
        />
      );
    }
    return <Box sx={{ p: 2 }}><LinearProgress /></Box>;
  }

  const refresh = async () => { await query.refetch(); };

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <PortfolioDetailWorkspaceShell
        notices={error ? <Alert severity="error">{error}</Alert> : undefined}
        saveStatus={isCreate ? undefined : saveStatus}
        activeTab="overview"
        tabs={[{ key: 'overview', label: t('utilities.title') }]}
        onTabChange={ignore}
        drawerStorageKey="kanap.utilities.drawerOpen"
        backLabel={t('utilities.title')}
        onBack={close}
        itemReference={utility?.reference}
        onCopyReference={utility ? () => { void navigator.clipboard?.writeText(utility.reference); } : undefined}
        history={utility ? { table: 'technologies', recordId: utility.id } : undefined}
        nav={!isCreate && nav.total > 0 ? {
          currentIndex: nav.index + 1,
          totalCount: nav.total,
          hasPrev: nav.hasPrev,
          hasNext: nav.hasNext,
          onPrev: () => openNeighbour(nav.prevId),
          onNext: () => openNeighbour(nav.nextId),
          previousLabel: t('utilities.previous'),
          nextLabel: t('utilities.next'),
        } : undefined}
        title={utility?.name ?? ''}
        titleFallback={t(isCreate ? 'utilities.new' : 'utilities.fallbackName')}
        canEditTitle={canManage}
        readOnly={!isCreate && !canManage}
        onTitleSave={(value) => {
          if (isCreate) creation.commit(value);
          else if (value.trim() && value.trim() !== utility?.name) patchUtility({ name: value.trim() }).catch(ignore);
        }}
        onTitleDraftChange={(value) => {
          if (!isCreate) { setTitleError(null); return; }
          setDraft(value);
          creation.onTitleDraftChange(value);
        }}
        titleError={isCreate ? creation.titleError : titleError}
        titleAutoEdit={isCreate}
        titleOnCancel={isCreate ? close : undefined}
        titleFocusRequest={creation.focusRequest}
        titleRequiredMessage={t('utilities.nameRequired')}
        isCreate={isCreate}
        forceDrawerOpen={isCreate}
        actions={isCreate ? (
          <CreationActions done={false} writing={creation.writing} onCreate={creation.create} onCancel={close} />
        ) : (
          <>
            {matchesRoute && utility && (
              <ChangeTypeButton
                items={[{ kind: 'utility', id: utility.id, reference: utility.reference, name: utility.name }]}
                onChanged={({ changed: [record] }) => navigate(softwarePath(record.kind, record.reference ?? record.id), { replace: true })}
              />
            )}
            {canDelete && utility && (
              <RecordDeleteButton
                base="/utilities"
                id={utility.id}
                name={utility.name}
                reference={utility.reference}
                deleteFailed="it:utilities.deleteFailed"
                confirmMessage={servers > 0 ? t('utilities.delete.fromServers', { count: servers }) : undefined}
                onDeleted={() => {
                  setDeletedId(utility.id);
                  navigate(listPath);
                }}
              />
            )}
            <TextTooltip asChild title={t('common:buttons.close')}>
              <IconButton aria-label={t('common:buttons.close')} onClick={close} size="small">
                <CloseIcon />
              </IconButton>
            </TextTooltip>
          </>
        )}
        properties={utility ? (
          <EditorProperty key={utility.id} value={utility.editor} disabled={!canManage} onSave={(editor) => { patchUtility({ editor }).catch(ignore); }} />
        ) : (
          <CreationPreview><EditorProperty value={null} disabled={false} onSave={ignore} /></CreationPreview>
        )}
      >
        {utility ? (
          // Keyed by utility: drafts start afresh on the next record.
          <Stack key={utility.id} spacing={3.5}>
            <TechnologyCatalogSuggestion base="/utilities" technology={utility} canManage={canManage} onAttached={refresh} onError={setError} />
            <VersionsTable technology={utility} canManage={canManage} onChanged={refresh} onError={setError} />
            {canManage && utility.versions.some((version) => version.catalog_key) && utility.versions.some((version) => !version.catalog_key) && (
              <TechnologyVersionMoves
                technologyId={utility.id}
                versionKey={utility.versions.map((version) => `${version.id}:${version.label}`).join('|')}
                onMoved={refresh}
                onError={setError}
              />
            )}
            <TechnologyServersTab technologyId={utility.id} versions={utility.versions} canManage={canManage} />
            <TechnologyVulnerabilitiesSection technologyId={utility.id} canEdit={canManage} recordPath={softwarePath('utility', reference)} />
            <SoftwareIdentifiers software={utility} canManage={canManage} onChange={patchUtility} />
            <UtilityNotes value={utility.notes} disabled={!canManage} onSave={(notes) => { patchUtility({ notes }).catch(ignore); }} />
          </Stack>
        ) : (
          <>
            <KnownProductMatches text={draft} disabled={creation.writing} onPick={pickProduct} />
            <CreationPreview>
              <Stack spacing={3.5}>
                <VersionsTable technology={EMPTY_UTILITY} canManage={false} onChanged={async () => undefined} onError={ignore} />
                <UtilityNotes value={null} disabled={false} onSave={ignore} />
              </Stack>
            </CreationPreview>
          </>
        )}
      </PortfolioDetailWorkspaceShell>
    </Box>
  );
}
