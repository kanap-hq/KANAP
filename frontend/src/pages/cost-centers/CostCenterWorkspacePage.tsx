import CloseRecordButton from '../../components/workspace/CloseRecordButton';
import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Stack, TextField, Typography } from '@mui/material';
import { CreationActions, saveEditsSince, useCreatedFromDraft, useCreationLeave, useCreationTitle, useDraftCreation } from '../../components/workspace/creation';
import { UNSCOPED_PLACEMENT, firstFill, useFillOnce, useLookupLabelMatch, useOnlyCompany, type FillValue } from '../../hooks/useOnlyChoice';
import { useRecordTab } from '../../hooks/useRecordTab';
import { useListFilters } from '../../hooks/useListContextSearch';
import { singleSetFilterValue } from '../../lib/listContext';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/AuthContext';
import { useDataAccessAdmin } from '../../auth/dataAccess';
import PortfolioDetailWorkspaceShell from '../portfolio/workspace/PortfolioDetailWorkspaceShell';
import { useKanapDialogs } from '../../components/design';
import { COST_CENTER_TREE_QUERY_KEY, useCostCenterTree } from '../../hooks/useCostCenterTree';
import { useCostCenterNav } from '../../hooks/useCostCenterNav';
import { useFieldDraft } from '../../hooks/useFieldDraft';
import {
  createCostCenter,
  deleteCostCenter,
  getCostCenter,
  updateCostCenter,
  type CostCenterDetail,
  type CostCenterKind,
  type CostCenterPatch,
} from '../../services/costCenters';
import { STATUS_DISABLED, deriveStatusFromDisabledAt } from '../../constants/status';
import { longFormSurfaceFieldSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import CostCenterPropertiesDrawer from './CostCenterPropertiesDrawer';
import {
  costCenterDeleteBlock,
  costCenterUsageLine,
  refusalField,
  type CostCenterField,
} from './costCenterFields';
import DeleteIconButton from '../../components/workspace/DeleteIconButton';
import RecordNotFound, { isNotFound } from '../../components/workspace/RecordNotFound';
import CostCenterAccessTab from './CostCenterAccessTab';

const LIST_PATH = '/master-data/cost-centers';
const EMPTY_SET: ReadonlySet<string> = new Set();
const NO_KINDS: CostCenterKind[] = [];
const CREATE_FIELDS: ReadonlySet<CostCenterField> = new Set<CostCenterField>([
  'code', 'name', 'kind', 'parent_id', 'company_id', 'owner_user_id', 'description',
]);
/** The draft's fields that Create sends and a patch can change. */
const DRAFT_FIELDS = [
  'code', 'name', 'kind', 'parent_id', 'company_id', 'owner_user_id', 'description', 'status', 'disabled_at',
] as const;
/** The fields whose refusal shows in the properties drawer. */
const DRAWER_FIELDS = ['code', 'kind', 'parent_id', 'company_id', 'owner_user_id', 'disabled_at'] as const;
const UNAVAILABLE_FOR_PARENT: CostCenterKind[] = ['cost_center'];

type TabKey = 'overview' | 'access';
const TAB_KEYS: TabKey[] = ['overview', 'access'];

type FieldErrors = Partial<Record<CostCenterField, string>>;

/** What a new cost center starts from. */
const NEW_COST_CENTER: CostCenterDetail = {
  id: '', code: '', name: '', kind: 'cost_center', parent_id: null, company_id: null, company_name: null,
  owner_user_id: null, owner_name: null, status: 'enabled', disabled_at: null, sort_order: 0, depth: 0,
  path: '', path_ids: [], parent_code: null, parent_name: null, description: null, opex_count: 0, capex_count: 0,
};

export default function CostCenterWorkspacePage() {
  const { t } = useTranslation(['master-data', 'common']);
  const dialogs = useKanapDialogs();
  const { hasLevel } = useAuth();
  const canAdminDataAccess = useDataAccessAdmin();
  const navigate = useNavigate();
  const { params, rememberTab } = useRecordTab('cost_center');
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const tree = useCostCenterTree();

  const id = String(params.id || '');
  const isCreate = id === 'new';
  // The cost center the draft has just created: its fields stay mounted, so that what is typed
  // while it is written, and the field being typed in, are kept.
  const fromDraft = useCreatedFromDraft('cost_centers', id);
  const rawTab = (params.tab as TabKey) || 'overview';
  const tab: TabKey = TAB_KEYS.includes(rawTab) && !(rawTab === 'access' && !canAdminDataAccess)
    ? rawTab
    : 'overview';
  const canEdit = hasLevel('cost_centers', 'member');
  const canDelete = hasLevel('cost_centers', 'admin');

  const detailKey = React.useMemo(() => ['cost-centers', 'detail', id] as const, [id]);
  const { data: stored, error: loadError } = useQuery({
    queryKey: detailKey,
    queryFn: () => getCostCenter(id),
    enabled: !isCreate && !!id,
  });
  // The new page is the cost center's own page on a draft: the fields write here, Create sends it.
  const [draft, setDraft] = React.useState<CostCenterDetail>(NEW_COST_CENTER);
  const draftRef = React.useRef(draft);
  const data = isCreate ? draft : stored;

  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [pageError, setPageError] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  // Autosave never blocks the fields: writes queue one after the other, so a response never
  // overwrites a newer one, and results for a record the user has left are dropped.
  const chainRef = React.useRef<Promise<unknown>>(Promise.resolve());
  const currentIdRef = React.useRef(id);
  currentIdRef.current = id;
  // A group turned into a cost center needs its company in the same write.
  const [pendingKind, setPendingKind] = React.useState<CostCenterKind | null>(null);

  React.useEffect(() => {
    // The draft's refusals stay on the record it became.
    if (fromDraft) return;
    setErrors({});
    setPageError(null);
    setPendingKind(null);
  }, [fromDraft, id]);

  const listContext = React.useMemo(() => {
    const sp = new URLSearchParams();
    for (const key of ['sort', 'q', 'filters', 'scope']) {
      const value = searchParams.get(key);
      if (value) sp.set(key, value);
    }
    return sp.toString();
  }, [searchParams]);

  const nav = useCostCenterNav({
    id,
    sort: searchParams.get('sort'),
    q: searchParams.get('q'),
    filters: searchParams.get('filters'),
    statusScope: searchParams.get('scope'),
    enabled: !isCreate,
  });

  const goTo = React.useCallback(
    (targetId: string | null, nextTab: TabKey = tab) => {
      if (targetId) navigate(`${LIST_PATH}/${targetId}/${nextTab}${listContext ? `?${listContext}` : ''}`);
    },
    [listContext, navigate, tab],
  );

  const handleClose = React.useCallback(() => {
    navigate(`${LIST_PATH}${listContext ? `?${listContext}` : ''}`);
  }, [listContext, navigate]);

  const afterWrite = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: COST_CENTER_TREE_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ['cost-centers-ids'] });
  }, [queryClient]);

  /** Shows a refusal under the field it names, else under the one saved. */
  const showRefusal = React.useCallback((e: unknown, field: CostCenterField | 'status') => {
    const message = getApiErrorMessage(e, t, t('costCenters.messages.saveFailed'));
    const target = refusalField(e) ?? (field === 'status' ? 'disabled_at' : field);
    if (target === 'name') setPageError(message);
    else setErrors((prev) => ({ ...prev, [target]: message }));
  }, [t]);

  const patch = React.useCallback(
    (body: CostCenterPatch, field: CostCenterField): Promise<boolean> => {
      if (isCreate) {
        setErrors((prev) => ({ ...prev, [field]: undefined }));
        draftRef.current = { ...draftRef.current, ...body };
        setDraft(draftRef.current);
        return Promise.resolve(true);
      }
      const recordId = data?.id;
      if (!recordId || !canEdit) return Promise.resolve(false);
      setErrors((prev) => ({ ...prev, [field]: undefined }));
      const run = async (): Promise<boolean> => {
        try {
          const saved = await updateCostCenter(recordId, body);
          queryClient.setQueryData(['cost-centers', 'detail', recordId], saved);
          afterWrite();
          return true;
        } catch (e) {
          if (currentIdRef.current !== recordId) return false;
          showRefusal(e, field);
          return false;
        }
      };
      const result = chainRef.current.then(run, run);
      chainRef.current = result.catch(() => undefined);
      return result;
    },
    [afterWrite, canEdit, data?.id, isCreate, queryClient, showRefusal],
  );

  const effectiveKind: CostCenterKind | undefined = pendingKind ?? data?.kind;
  // ----- What is obvious for a new node (lot A2) -----
  // The list filtered on one type gives it; a cost center then takes the company the list is filtered
  // on, else the one company of the workspace. Each as the person's choice, once.
  const creationFilters = useListFilters(searchParams, null);
  const filterOf = (colId: string): string | null | undefined => {
    if (!isCreate) return null;
    return creationFilters.ready ? singleSetFilterValue(creationFilters.filters, colId) : undefined;
  };
  const kindFilter = filterOf('kind');
  const kindValue: FillValue = kindFilter === undefined ? undefined
    : (kindFilter === 'cost_center' || kindFilter === 'group' ? kindFilter : null);
  // The type holds a default on the draft (a cost center): a list filtered on groups replaces it.
  useFillOnce({
    isNew: isCreate,
    key: 'kind',
    empty: draft.kind === 'cost_center',
    value: kindValue === 'cost_center' ? null : kindValue,
    fill: () => { void patch({ kind: 'group', company_id: null }, 'kind'); },
  });
  const companyFilter = filterOf('company_name');
  const filterCompany = useLookupLabelMatch<{ id: string; name: string }>({
    endpoint: '/companies/lookup',
    label: companyFilter ?? null,
    labelOf: (company) => company.name,
    enabled: isCreate,
  });
  const onlyCompany = useOnlyCompany(UNSCOPED_PLACEMENT, isCreate);
  // The company waits for the type: a group takes none.
  const kindSettled = kindValue !== undefined && (kindValue === null || kindValue === draft.kind);
  useFillOnce({
    isNew: isCreate,
    key: kindSettled && draft.kind === 'cost_center' ? 'company_id' : null,
    empty: !draft.company_id,
    value: firstFill(companyFilter === undefined ? undefined : filterCompany, onlyCompany),
    fill: (companyId) => { void patch({ company_id: companyId }, 'company_id'); },
  });

  const handleKindChange = (next: CostCenterKind) => {
    if (!data) return;
    setErrors((prev) => ({ ...prev, kind: undefined, company_id: undefined }));
    // A draft takes the type alone; Create asks for the company of a cost center.
    if (isCreate) {
      void patch(next === 'group' ? { kind: next, company_id: null } : { kind: next }, 'kind');
      return;
    }
    if (next === data.kind) {
      setPendingKind(null);
      return;
    }
    if (next === 'group') {
      setPendingKind(null);
      void patch({ kind: 'group', company_id: null }, 'kind');
      return;
    }
    setPendingKind('cost_center');
    setErrors((prev) => ({ ...prev, company_id: t('costCenters.messages.chooseCompany') }));
  };

  const handleCompanyChange = async (companyId: string | null) => {
    if (!data || !companyId) return;
    if (pendingKind === 'cost_center' && !isCreate) {
      const ok = await patch({ kind: 'cost_center', company_id: companyId }, 'company_id');
      if (ok) setPendingKind(null);
      return;
    }
    if (companyId !== data.company_id) void patch({ company_id: companyId }, 'company_id');
  };

  const handleDelete = async () => {
    if (!data || !canDelete) return;
    // A record page always asks first.
    const confirmed = await dialogs.confirm({
      title: t('common:delete.recordTitle', { name: data.name }),
      message: t('common:delete.cannotUndo'),
      confirmLabel: t('common:buttons.delete'),
      intent: 'danger',
    });
    if (!confirmed) return;
    setDeleting(true);
    setPageError(null);
    try {
      await deleteCostCenter(data.id);
      void queryClient.invalidateQueries({ queryKey: ['cost-centers'] });
      afterWrite();
      handleClose();
    } catch (e) {
      setPageError(getApiErrorMessage(e, t, t('costCenters.messages.deleteFailed')));
    } finally {
      setDeleting(false);
    }
  };

  const excludeParentIds = React.useMemo(
    () => (data ? tree.descendantIds(data.id) : EMPTY_SET),
    [data, tree],
  );

  const usage = data ? costCenterUsageLine(t, data.opex_count ?? 0, data.capex_count ?? 0) : null;
  const childCount = React.useMemo(
    () => (data ? tree.nodes.filter((node) => node.parent_id === data.id).length : 0),
    [data, tree.nodes],
  );
  // The server refuses these deletes anyway; the page already knows, so it says why up front.
  const deleteBlock = data ? costCenterDeleteBlock(t, usage, childCount) : null;
  const disabled = !canEdit;

  // The draft is created once it has its name, its code and, for a cost center, its company; the
  // node then opens, every tab available, with Done (kept, back where the creation started) and
  // Cancel (deleted).
  const leave = useCreationLeave(handleClose);
  const title = useCreationTitle({
    requiredMessage: t('costCenters.messages.nameRequired'),
    onCancel: leave,
    onCommit: () => creation.attempt(),
  });
  // The required fields the node still lacks: Create marks them on their label.
  const missingOf = (form: CostCenterDetail | undefined): CostCenterField[] => (form ? ([
    !form.code && 'code' as const,
    form.kind === 'cost_center' && !form.company_id && 'company_id' as const,
  ] as Array<CostCenterField | false>).filter((key): key is CostCenterField => !!key) : []);
  /** The draft as Create sends it: the trimmed name, the company only for a cost center. */
  const draftAsSent = (): CostCenterDetail => ({
    ...draftRef.current,
    name: title.current().trim(),
    company_id: draftRef.current.kind === 'cost_center' ? draftRef.current.company_id : null,
  });
  const creation = useDraftCreation({
    isCreate,
    family: 'cost_centers',
    apiBase: '/cost-centers',
    recordId: stored?.id ?? null,
    listPath: `${LIST_PATH}${listContext ? `?${listContext}` : ''}`,
    recordLabel: t('costCenters.creationRecord'),
    queryKeyPrefixes: ['cost-centers'],
    ready: () => !!title.current().trim() && missingOf(draftRef.current).length === 0,
    missing: () => missingOf(isCreate ? draftRef.current : stored),
    valueOf: (key) => (isCreate ? draftRef.current : stored)?.[key as 'code' | 'company_id'],
    post: async () => {
      const form = draftAsSent();
      setPageError(null);
      try {
        const created = await createCostCenter({
          code: form.code,
          name: form.name,
          kind: form.kind,
          parent_id: form.parent_id,
          company_id: form.company_id,
          owner_user_id: form.owner_user_id,
          description: form.description,
          status: form.status,
          disabled_at: form.disabled_at,
        });
        void queryClient.invalidateQueries({ queryKey: ['cost-centers'] });
        afterWrite();
        // The page moves to the cost center with its data in hand, and keeps what was typed since the
        // draft was sent (the next field, while the cost center was written): saved on the cost center.
        const createdKey = ['cost-centers', 'detail', created.id] as const;
        await queryClient.fetchQuery({ queryKey: createdKey, queryFn: () => getCostCenter(created.id) }).catch(() => undefined);
        await saveEditsSince({
          sent: form,
          now: draftAsSent,
          fields: DRAFT_FIELDS,
          save: async (edits) => {
            // A type is saved with its company.
            const withCompany = 'kind' in edits ? { company_id: draftAsSent().company_id } : {};
            queryClient.setQueryData(createdKey, await updateCostCenter(created.id, { ...edits, ...withCompany }));
            afterWrite();
          },
          refuse: showRefusal,
        });
        return { id: created.id, token: created.creation_token, path: `${LIST_PATH}/${created.id}/overview${listContext ? `?${listContext}` : ''}` };
      } catch (e) {
        const message = getApiErrorMessage(e, t, t('costCenters.messages.createFailed'));
        const field = refusalField(e);
        // A refusal goes under the field it names when the page shows that field.
        if (field === 'name') title.refuse(message);
        else if (field && CREATE_FIELDS.has(field) && !(field === 'company_id' && form.kind !== 'cost_center')) {
          setErrors((prev) => ({ ...prev, [field]: message }));
        } else setPageError(message);
        return null;
      }
    },
    onError: setPageError,
  });
  React.useEffect(() => { creation.attempt(); }, [creation.attempt, draft]);
  const handleCreate = () => {
    if (!canEdit && !creation.beingCreated) return;
    creation.create(title.require);
  };

  const actions = isCreate || creation.beingCreated ? (
    <CreationActions
      onCreate={handleCreate}
      onCancel={isCreate ? leave : () => { void creation.cancelCreation(); }}
      busy={!canEdit || creation.cancelling}
      writing={creation.writing}
      done={!isCreate}
    />
  ) : (
    <>
      {canDelete && data && (
        <DeleteIconButton onClick={() => void handleDelete()} disabled={deleting || !!deleteBlock} />
      )}
      <CloseRecordButton onClose={handleClose} />
    </>
  );


  if (!isCreate && !stored && isNotFound(loadError)) return <RecordNotFound listPath={`${LIST_PATH}${listContext ? `?${listContext}` : ''}`} />;

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <PortfolioDetailWorkspaceShell
        notices={(pageError || loadError) ? (
          <Alert severity="error" onClose={pageError ? () => setPageError(null) : undefined}>
            {pageError ?? t('costCenters.messages.loadFailed')}
          </Alert>
        ) : undefined}
        activeTab={tab}
        tabs={[
          { key: 'overview', label: t('shared.labels.overview') },
          ...(canAdminDataAccess ? [{ key: 'access', label: t('shared.labels.access'), disabled: isCreate }] : []),
        ]}
        onTabChange={(next) => goTo(id, next as TabKey)}
        onTabClick={rememberTab}
        drawerStorageKey="kanap.costCenters.drawerOpen"
        backLabel={t('costCenters.title')}
        onBack={isCreate ? leave : handleClose}
        itemReference={isCreate ? null : data?.code ?? null}
        onCopyReference={!isCreate && data?.code ? () => { void navigator.clipboard?.writeText(data.code); } : undefined}
        {...(isCreate ? title.shellProps : {
          title: data?.name ?? '',
          canEditTitle: canEdit && !!data,
          onTitleSave: (next: string) => {
            if (data && next !== data.name) void patch({ name: next }, 'name');
          },
        })}
        titleFallback={isCreate ? t('costCenters.newCostCenter') : t('costCenters.fallback')}
        isCreate={isCreate}
        // A new record's required fields sit in the drawer: it stays open.
        // A refusal said in the drawer stays in sight.
        forceDrawerOpen={isCreate || DRAWER_FIELDS.some((field) => errors[field])}
        nav={!isCreate && nav.total > 0 ? {
          currentIndex: nav.index + 1,
          totalCount: nav.total,
          hasPrev: nav.hasPrev,
          hasNext: nav.hasNext,
          onPrev: () => goTo(nav.prevId),
          onNext: () => goTo(nav.nextId),
          previousLabel: t('costCenters.previous'),
          nextLabel: t('costCenters.next'),
        } : undefined}
        actions={actions}
        history={id && !isCreate ? { table: 'cost_centers', recordId: id } : undefined}
        properties={data && effectiveKind ? (
          <CostCenterPropertiesDrawer
            key={fromDraft || isCreate ? 'draft' : data.id}
            node={data}
            kind={effectiveKind}
            disabled={disabled}
            errors={errors}
            missing={creation.marked}
            excludeParentIds={excludeParentIds}
            // A group that contains nodes cannot become a cost center, so the choice is not offered.
            unavailableKinds={data.kind === 'group' && childCount > 0 ? UNAVAILABLE_FOR_PARENT : NO_KINDS}
            onCodeCommit={(code) => void patch({ code }, 'code')}
            onKindChange={handleKindChange}
            onParentChange={(parentId) => {
              if (parentId !== data.parent_id) void patch({ parent_id: parentId }, 'parent_id');
            }}
            onCompanyChange={(companyId) => void handleCompanyChange(companyId)}
            onOwnerChange={(userId) => {
              if (userId !== data.owner_user_id) void patch({ owner_user_id: userId }, 'owner_user_id');
            }}
            onDisabledAtChange={(disabledAt) => {
              if (disabledAt === data.disabled_at) return;
              void patch({ status: deriveStatusFromDisabledAt(disabledAt), disabled_at: disabledAt }, 'disabled_at');
            }}
            // Disable now: the status alone, the server sets the end of validity from its own clock.
            onDisableNow={() => void patch({ status: STATUS_DISABLED }, 'disabled_at')}
          />
        ) : <Box />}
      >
        {data && tab === 'overview' && (
          <Stack spacing={2.5} sx={{ maxWidth: 900 }}>
            {!isCreate && (canDelete ? deleteBlock ?? usage : usage) && (
              <Typography data-testid="cost-center-usage" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
                {canDelete ? deleteBlock ?? usage : usage}
              </Typography>
            )}
            <DescriptionField
              key={fromDraft || isCreate ? 'draft' : data.id}
              value={data.description ?? ''}
              disabled={disabled}
              error={errors.description}
              onCommit={(description) => void patch({ description }, 'description')}
            />
          </Stack>
        )}
        {data && tab === 'access' && canAdminDataAccess && (
          <CostCenterAccessTab
            costCenterId={data.id}
            companyId={data.company_id}
            companyItemNumber={data.company_item_number}
            nodeLabel={data.code ? `${data.name} (${data.code})` : data.name}
          />
        )}
      </PortfolioDetailWorkspaceShell>
    </Box>
  );
}

function DescriptionField({
  value,
  disabled,
  error,
  onCommit,
}: {
  value: string;
  disabled: boolean;
  error?: string;
  onCommit: (next: string | null) => void;
}) {
  const { t } = useTranslation(['master-data']);
  const { draft, setDraft, onFocus, onBlur } = useFieldDraft(value, undefined, !!error);
  return (
    <Box data-creation-description={disabled ? undefined : ''}>
      <Typography sx={{ fontSize: 12, fontWeight: 500, color: 'kanap.text.tertiary', mb: 1 }}>
        {t('costCenters.fields.description')}
      </Typography>
      <TextField
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={onFocus}
        onBlur={() => {
          onBlur();
          const next = draft.trim();
          if (next !== value.trim()) onCommit(next || null);
        }}
        multiline
        minRows={3}
        variant="standard"
        placeholder={t('costCenters.placeholders.description')}
        disabled={disabled}
        error={!!error}
        helperText={error}
        sx={longFormSurfaceFieldSx}
        inputProps={{ 'aria-label': t('costCenters.fields.description') }}
      />
    </Box>
  );
}
