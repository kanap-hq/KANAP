import CloseRecordButton from '../../components/workspace/CloseRecordButton';
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { CreationActions, saveEditsSince, useCreatedFromDraft, useCreationLeave, useCreationTitle, useDraftCreation } from '../../components/workspace/creation';
import { useAuth } from '../../auth/AuthContext';
import PortfolioDetailWorkspaceShell from '../portfolio/workspace/PortfolioDetailWorkspaceShell';
import { KanapDialog, PropertyGroup, PropertyRow } from '../../components/design';
import StatusLifecycleField from '../../components/fields/StatusLifecycleField';
import LineTypeUsageSelect, { LineTypeUsageConflictNote } from '../../components/fields/LineTypeUsageSelect';
import { ANALYTICS_AXES_QUERY_KEY, axisAppliesTo, useAnalyticsAxes } from '../../hooks/useAnalyticsAxes';
import { useAnalyticsNav } from '../../hooks/useAnalyticsNav';
import {
  analyticsFieldKey,
  analyticsLinkedValuesKey,
  createAnalyticsValue,
  deleteAnalyticsValue,
  getAnalyticsValue,
  getAnalyticsValueLinkedValues,
  getAnalyticsValuesLinkedValueCount,
  isAnalyticsActive,
  setAnalyticsValueLinkedValue,
  updateAnalyticsValue,
  type AnalyticsAxis,
  type AnalyticsLinkedValue,
  type AnalyticsRunBuild,
  type AnalyticsValueDetail,
  type AnalyticsValuePatch,
} from '../../services/analytics';
import AnalyticsCategorySelect from '../../components/fields/AnalyticsCategorySelect';
import { STATUS_DISABLED, deriveStatusFromDisabledAt, normalizeStatus } from '../../constants/status';
import { LINE_TYPES, lineTypeUsageConflict, parseLineTypeUsage, usageAllowsLineType, type LineType } from '../../constants/lineTypeUsage';
import { oneOffListLink } from '../reports/reportListLink';
import ListLinkAnchor from '../reports/ListLinkAnchor';
import { keepValues } from '../reports/reportAggregates';
import { drawerMenuItemSx, drawerSelectSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import AnalyticsDescriptionField from './AnalyticsDescriptionField';
import {
  ANALYTICS_LIST_PATH,
  analyticsRefusalField,
  deleteConfirmation,
  linkedFieldLabel,
  usedLineCount,
  type AnalyticsField,
} from './analyticsFields';
import AnalyticsLinesUsage from './AnalyticsLinesUsage';
import DeleteIconButton from '../../components/workspace/DeleteIconButton';
import RecordNotFound, { isNotFound } from '../../components/workspace/RecordNotFound';

type FieldErrors = Partial<Record<AnalyticsField, string>>;

const DRAWER_KEY = 'kanap.analyticsValues.drawerOpen';
/** What a new value starts from; its dimension is the page's (see `fallbackAxisId`). */
const NEW_VALUE: AnalyticsValueDetail = {
  id: '', axis_id: '', name: '', description: null, applies_to: null, sort_order: 0, status: 'enabled', disabled_at: null,
};
const LIST_CONTEXT_KEYS = ['sort', 'q', 'filters', 'scope'];
/** The draft's fields that Create sends and a patch can change (the dimension is chosen at creation only). */
const DRAFT_FIELDS = ['name', 'description', 'applies_to', 'status', 'disabled_at'] as const;
/** The fields whose refusal shows in the properties drawer. */
const DRAWER_FIELDS = ['axis_id', 'applies_to', 'disabled_at'] as const;

/** A value of an analytics dimension, on the standard workspace shell with autosave. */
export default function AnalyticsWorkspacePage() {
  const { t } = useTranslation(['master-data', 'common']);
  const { hasLevel } = useAuth();
  const navigate = useNavigate();
  const params = useParams();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const axes = useAnalyticsAxes();

  const id = String(params.id || '');
  const isCreate = id === 'new';
  // The value the draft has just created: its fields stay mounted, so that what is typed
  // while it is written, and the field being typed in, are kept.
  const fromDraft = useCreatedFromDraft('analytics_categories', id);
  const canEdit = hasLevel('analytics', 'member');
  const canDelete = hasLevel('analytics', 'admin');

  const detailKey = React.useMemo(() => ['analytics-categories', 'detail', id] as const, [id]);
  // The value just deleted here: the page still renders while it leaves, without reading it again.
  const [deletedId, setDeletedId] = React.useState<string | null>(null);
  const { data: stored, error: loadError } = useQuery({
    queryKey: detailKey,
    queryFn: () => getAnalyticsValue(id),
    enabled: !isCreate && !!id && id !== deletedId,
  });
  // The new page is the value's own page on a draft: the fields write here, Create sends it.
  const [draft, setDraft] = React.useState<AnalyticsValueDetail>(NEW_VALUE);
  const draftRef = React.useRef(draft);
  const [chosenAxisId, setChosenAxisId] = React.useState<string | null>(null);
  // A new value goes into an enabled dimension: the page's one when it is enabled, else the first.
  const requestedAxisId = searchParams.get('axis');
  const fallbackAxisId = React.useMemo(() => {
    if (requestedAxisId && axes.enabled.some((axis) => axis.id === requestedAxisId)) return requestedAxisId;
    return axes.enabled[0]?.id ?? null;
  }, [axes.enabled, requestedAxisId]);
  const newAxisId = chosenAxisId ?? fallbackAxisId;
  // Under a dimension restricted to one type, a value cannot be restricted to the other: a choice
  // made under another dimension falls back to OPEX and CAPEX.
  const newAxis = newAxisId ? axes.byId.get(newAxisId) : undefined;
  const newAppliesTo = draft.applies_to && draft.applies_to === excludedLineType(newAxis) ? null : draft.applies_to;
  const excludedRef = React.useRef<LineType | null>(null);
  excludedRef.current = excludedLineType(newAxis);
  const data = isCreate ? { ...draft, axis_id: newAxisId ?? '', applies_to: newAppliesTo } : stored;

  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [pageError, setPageError] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  // The linked values the delete takes, checked again when Delete is clicked.
  const [linkedValueCount, setLinkedValueCount] = React.useState(0);
  // Autosave never blocks the fields: writes queue one after the other, so a response never
  // overwrites a newer one, and results for a record the user has left are dropped.
  const chainRef = React.useRef<Promise<unknown>>(Promise.resolve());
  const currentIdRef = React.useRef(id);
  currentIdRef.current = id;

  React.useEffect(() => {
    // The draft's refusals stay on the record it became.
    if (fromDraft) return;
    setErrors({});
    setPageError(null);
  }, [fromDraft, id]);

  // The value's own dimension once loaded (a stale link may name another), so prev/next and the way
  // back stay in it; the list's until then.
  const axisId = (isCreate ? null : data?.axis_id) || searchParams.get('axis') || null;

  const listContext = React.useMemo(() => {
    const sp = new URLSearchParams();
    for (const key of LIST_CONTEXT_KEYS) {
      const value = searchParams.get(key);
      if (value) sp.set(key, value);
    }
    if (axisId) sp.set('axis', axisId);
    return sp.toString();
  }, [axisId, searchParams]);

  const nav = useAnalyticsNav({
    id,
    sort: searchParams.get('sort'),
    q: searchParams.get('q'),
    filters: searchParams.get('filters'),
    statusScope: searchParams.get('scope'),
    extraParams: axisId ? { axis_id: axisId } : undefined,
    enabled: !isCreate && !!axisId,
  });

  const goTo = React.useCallback(
    (targetId: string | null, context: string = listContext) => {
      if (targetId) navigate(`${ANALYTICS_LIST_PATH}/${targetId}/overview${context ? `?${context}` : ''}`);
    },
    [listContext, navigate],
  );

  const handleClose = React.useCallback(() => {
    navigate(`${ANALYTICS_LIST_PATH}${listContext ? `?${listContext}` : ''}`);
  }, [listContext, navigate]);

  const afterWrite = React.useCallback((recordId: string) => {
    void queryClient.invalidateQueries({
      queryKey: ['analytics-categories'],
      predicate: (query) => !(query.queryKey[1] === 'detail' && query.queryKey[2] === recordId),
    });
    void queryClient.invalidateQueries({ queryKey: ['analytics-ids'] });
    // The dimensions and, by prefix, each dimension's detail: its value and line counts drive its Delete.
    void queryClient.invalidateQueries({ queryKey: ANALYTICS_AXES_QUERY_KEY });
  }, [queryClient]);

  /** Shows a refusal under the field it names, else under the one saved. */
  const showRefusal = React.useCallback((e: unknown, field: AnalyticsField | 'status') => {
    const message = getApiErrorMessage(e, t, t('analytics.messages.saveFailed'));
    const target = analyticsRefusalField(e) ?? (field === 'status' ? 'disabled_at' : field);
    if (target === 'name') setPageError(message);
    else setErrors((prev) => ({ ...prev, [target]: message }));
  }, [t]);

  const patch = React.useCallback(
    (body: AnalyticsValuePatch, field: AnalyticsField): Promise<boolean> => {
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
          const saved = await updateAnalyticsValue(recordId, body);
          // Keep the usage counts when the write response leaves them out.
          queryClient.setQueryData(['analytics-categories', 'detail', recordId], (prev: typeof data) => ({ ...prev, ...saved }));
          afterWrite(recordId);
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

  /** `force`: the budget lines using the value lose it (the confirmation said so). */
  const handleDelete = async (force: boolean) => {
    if (!data || !canDelete || deleting) return;
    const recordId = data.id;
    setDeleting(true);
    setPageError(null);
    try {
      await (force ? deleteAnalyticsValue(recordId, { force: true }) : deleteAnalyticsValue(recordId));
      setConfirmOpen(false);
      setDeletedId(recordId);
      // Dropped before the lists read again: neither the value nor its linked values exist now.
      queryClient.removeQueries({ queryKey: ['analytics-categories', 'detail', recordId] });
      queryClient.removeQueries({ queryKey: analyticsLinkedValuesKey(recordId) });
      afterWrite(recordId);
      // The user may have moved to another value meanwhile: the result is not theirs to see.
      if (currentIdRef.current === recordId) handleClose();
    } catch (e) {
      setConfirmOpen(false);
      if (currentIdRef.current === recordId) {
        setPageError(getApiErrorMessage(e, t, t('analytics.messages.deleteFailed')));
        // Its counts may be stale (a line linked elsewhere): the next Delete asks with the new ones.
        void queryClient.invalidateQueries({ queryKey: ['analytics-categories', 'detail', recordId] });
      }
    } finally {
      setDeleting(false);
    }
  };

  // The draft is created once it has its name and its dimension; the value then opens, every tab
  // available, with Done (kept, back where the creation started) and Cancel (deleted).
  const leave = useCreationLeave(handleClose);
  const title = useCreationTitle({
    requiredMessage: t('analytics.messages.nameRequired'),
    onCancel: leave,
    onCommit: () => creation.attempt(),
  });
  const dimensionMissing = !newAxisId;
  /** The draft as Create sends it: the trimmed name, no line type the dimension leaves out. */
  const draftAsSent = (): AnalyticsValueDetail => {
    const values = draftRef.current;
    return {
      ...values,
      name: title.current().trim(),
      applies_to: values.applies_to && values.applies_to === excludedRef.current ? null : values.applies_to,
    };
  };
  const creation = useDraftCreation({
    isCreate,
    family: 'analytics_categories',
    apiBase: '/analytics-categories',
    recordId: stored?.id ?? null,
    listPath: `${ANALYTICS_LIST_PATH}${listContext ? `?${listContext}` : ''}`,
    recordLabel: t('analytics.valueCreationRecord'),
    queryKeyPrefixes: ['analytics'],
    ready: () => axes.ready && !!title.current().trim() && !dimensionMissing,
    // The dimension is chosen once, on the draft: Create marks it while none is chosen.
    missing: () => (isCreate && dimensionMissing ? ['axis_id'] : []),
    valueOf: () => newAxisId,
    post: async () => {
      const sent = draftAsSent();
      const { name, description, applies_to, status, disabled_at } = sent;
      setPageError(null);
      try {
        const created = await createAnalyticsValue({
          axis_id: newAxisId ?? '',
          name,
          description,
          applies_to,
          status,
          disabled_at,
        });
        void queryClient.invalidateQueries({ queryKey: ['analytics-categories'] });
        void queryClient.invalidateQueries({ queryKey: ['analytics-ids'] });
        void queryClient.invalidateQueries({ queryKey: ANALYTICS_AXES_QUERY_KEY });
        // The page moves to the value with its data in hand, and keeps what was typed since the
        // draft was sent (the next field, while the value was written): saved on the value.
        const createdKey = ['analytics-categories', 'detail', created.id] as const;
        await queryClient.fetchQuery({ queryKey: createdKey, queryFn: () => getAnalyticsValue(created.id) }).catch(() => undefined);
        await saveEditsSince({
          sent,
          now: draftAsSent,
          fields: DRAFT_FIELDS,
          save: async (edits) => {
            const saved = await updateAnalyticsValue(created.id, edits);
            queryClient.setQueryData(createdKey, (prev: AnalyticsValueDetail | undefined) => ({ ...prev, ...saved }));
            afterWrite(created.id);
          },
          refuse: showRefusal,
        });
        return { id: created.id, token: created.creation_token, path: `${ANALYTICS_LIST_PATH}/${created.id}/overview${listContext ? `?${listContext}` : ''}` };
      } catch (e) {
        const message = getApiErrorMessage(e, t, t('analytics.messages.createFailed'));
        const field = analyticsRefusalField(e);
        if (field === 'name') title.refuse(message);
        else if (field === 'description' || field === 'axis_id' || field === 'applies_to') setErrors((prev) => ({ ...prev, [field]: message }));
        else setPageError(message);
        return null;
      }
    },
    onError: setPageError,
  });
  React.useEffect(() => { creation.attempt(); }, [creation.attempt, draft, newAxisId, axes.ready]);
  const handleCreate = () => {
    if (!creation.beingCreated && (!canEdit || !axes.ready)) return;
    creation.create(title.require);
  };

  const axis = data ? axes.byId.get(data.axis_id) : undefined;
  const dimensionLabel = axis?.name ?? data?.axis_name ?? '';
  const lineCount = usedLineCount(data?.opex_count, data?.capex_count);
  const links = [
    data?.linked_value_count ? t('analytics.usage.links', { count: data.linked_value_count }) : '',
    data?.linked_from_count ? t('analytics.usage.linkedFrom', { count: data.linked_from_count }) : '',
  ].filter(Boolean).join(' · ');
  // Always asked: unused, a plain Delete; used, the dialog says the lines lose it ("Delete anyway"). Disabling stays possible.
  const confirmation = data ? deleteConfirmation(t, { kind: 'value', name: data.name, lineCount, linkedValueCount }) : null;
  const askDelete = async () => {
    if (!data) return;
    const recordId = data.id;
    setDeleting(true);
    // Without an answer, the dialog says what it knows.
    const count = await getAnalyticsValuesLinkedValueCount([recordId]).catch(() => (data.linked_value_count ?? 0) + (data.linked_from_count ?? 0));
    setDeleting(false);
    if (currentIdRef.current !== recordId) return;
    setLinkedValueCount(count);
    setConfirmOpen(true);
  };
  const disabled = !canEdit;

  const actions = isCreate || creation.beingCreated ? (
    <CreationActions
      onCreate={handleCreate}
      onCancel={isCreate ? leave : () => { void creation.cancelCreation(); }}
      busy={!canEdit || creation.cancelling || !axes.ready}
      writing={creation.writing}
      done={!isCreate}
    />
  ) : (
    <>
      {canDelete && data && (
        <DeleteIconButton onClick={() => { void askDelete(); }} disabled={deleting} />
      )}
      <CloseRecordButton onClose={handleClose} />
    </>
  );

  if (!isCreate && !stored && isNotFound(loadError)) return <RecordNotFound listPath={`${ANALYTICS_LIST_PATH}${listContext ? `?${listContext}` : ''}`} />;

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <PortfolioDetailWorkspaceShell
        notices={(pageError || loadError) ? (
          <Alert severity="error" onClose={pageError ? () => setPageError(null) : undefined}>
            {pageError ?? t('analytics.messages.loadFailed')}
          </Alert>
        ) : undefined}
        activeTab="overview"
        tabs={[{ key: 'overview', label: t('shared.labels.overview') }]}
        onTabChange={() => undefined}
        drawerStorageKey={DRAWER_KEY}
        backLabel={t('analytics.title')}
        onBack={isCreate ? leave : handleClose}
        {...(isCreate ? title.shellProps : {
          title: data?.name ?? '',
          canEditTitle: canEdit && !!data,
          onTitleSave: (next: string) => {
            if (data && next !== data.name) void patch({ name: next }, 'name');
          },
        })}
        titleFallback={isCreate ? t('analytics.newValue') : t('analytics.valueFallback')}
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
          previousLabel: t('analytics.previousValue'),
          nextLabel: t('analytics.nextValue'),
        } : undefined}
        actions={actions}
        history={data && !isCreate ? { table: 'analytics_categories', recordId: data.id } : undefined}
        properties={data ? (
          <>
          <PropertyGroup>
            {isCreate ? (
              // The dimension is chosen once, at creation.
              <PropertyRow label={t('analytics.fields.dimension')} required missing={creation.marked.has('axis_id')}>
                <TextField
                  select
                  value={newAxisId ?? ''}
                  onChange={(e) => {
                    setChosenAxisId(e.target.value || null);
                    setErrors((prev) => ({ ...prev, axis_id: undefined }));
                  }}
                  variant="standard"
                  sx={drawerSelectSx}
                  disabled={!axes.ready}
                  error={!!errors.axis_id}
                  helperText={errors.axis_id}
                  inputProps={{ 'aria-label': t('analytics.fields.dimension') }}
                >
                  {axes.enabled.map((option) => (
                    <MenuItem key={option.id} value={option.id} sx={drawerMenuItemSx}>
                      {option.name}
                    </MenuItem>
                  ))}
                </TextField>
              </PropertyRow>
            ) : (
              <PropertyRow label={t('analytics.fields.dimension')}>
                <Typography data-testid="analytics-value-dimension" sx={{ fontSize: 13, lineHeight: 1.4, py: '6px' }}>
                  {dimensionLabel}
                </Typography>
              </PropertyRow>
            )}
            <ValueAppliesToRow
              value={data}
              axis={axis}
              dimensionLabel={dimensionLabel}
              disabled={disabled}
              error={errors.applies_to}
              onChange={(appliesTo) => void patch({ applies_to: appliesTo }, 'applies_to')}
            />
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, py: '5px' }}>
              <Typography sx={{ fontSize: 12, lineHeight: 1.3, color: 'kanap.text.tertiary' }}>
                {t('analytics.fields.lifecycle')}
              </Typography>
              <StatusLifecycleField
                status={normalizeStatus(data.status)}
                // The date carries the change (the switch sets it too); the server derives the status from it.
                onStatusChange={() => undefined}
                disabledAt={data.disabled_at}
                onDisabledAtChange={(disabledAt) => {
                  if (disabledAt === data.disabled_at) return;
                  void patch({ status: deriveStatusFromDisabledAt(disabledAt), disabled_at: disabledAt }, 'disabled_at');
                }}
                // Disable now: the status alone, the server sets the end of validity from its own clock.
                onDisableNow={() => void patch({ status: STATUS_DISABLED }, 'disabled_at')}
                disabled={disabled}
                disabledAtError={!!errors.disabled_at}
                disabledAtHelperText={errors.disabled_at}
              />
            </Box>
          </PropertyGroup>
          {/* The linked values are set once the value exists. */}
          {!isCreate && data.id && (
            <LinkedValueRows
              valueId={data.id}
              holds={LINE_TYPES.filter((lineType) => usageAllowsLineType(data.applies_to, lineType) && usageAllowsLineType(axis?.applies_to, lineType))}
              disabled={disabled}
              onSaved={() => {
                afterWrite(data.id);
                void queryClient.invalidateQueries({ queryKey: detailKey, exact: true });
              }}
            />
          )}
          </>
        ) : <Box />}
      >
        {data && (
          <Stack spacing={2.5} sx={{ maxWidth: 900 }}>
            {!isCreate && <Typography data-testid="analytics-value-usage" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
              {/*
                The lines holding this value, by its name in the dimension's list column. The list has no column
                for a disabled dimension and would drop the filter: plain text then (and while the dimension loads).
              */}
              {(lineCount > 0 || !links) && <AnalyticsLinesUsage
                kind="value"
                lineCount={lineCount}
                filters={axis && isAnalyticsActive(axis) ? { [analyticsFieldKey(axis.id)]: keepValues([data.name]) } : null}
              />}
              {lineCount > 0 && links && ' · '}
              {links}
            </Typography>}
            <AnalyticsDescriptionField
              key={fromDraft || isCreate ? 'draft' : data.id}
              value={data.description ?? ''}
              disabled={disabled}
              error={errors.description}
              placeholder={t('analytics.placeholders.valueDescription')}
              onCommit={(description) => void patch({ description }, 'description')}
            />
          </Stack>
        )}
      </PortfolioDetailWorkspaceShell>
      {confirmation && (
        <KanapDialog
          open={confirmOpen}
          title={confirmation.title}
          onClose={() => { if (!deleting) setConfirmOpen(false); }}
          onSave={() => handleDelete(confirmation.force)}
          saveLabel={confirmation.confirmLabel}
          saveVariant="action-danger"
          saveLoading={deleting}
          footerLeft={deleting && (
            <Typography role="status" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
              {t('common:status.deleting')}
            </Typography>
          )}
        >
          <Typography data-testid="analytics-delete-confirmation" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
            {confirmation.body}
          </Typography>
        </KanapDialog>
      )}
    </Box>
  );
}

/**
 * The value's linked values, one row per field its dimension fills (none when it fills none): Run
 * or build, or a value of the dimension filled. Each choice is saved at once; emptying the field
 * clears the linked value.
 */
function LinkedValueRows({ valueId, holds, disabled, onSaved }: { valueId: string; holds: LineType[]; disabled: boolean; onSaved: () => void }) {
  const { t } = useTranslation(['master-data', 'common']);
  const queryClient = useQueryClient();
  const axes = useAnalyticsAxes();
  const key = analyticsLinkedValuesKey(valueId);
  const { data: rows = [] } = useQuery({ queryKey: key, queryFn: () => getAnalyticsValueLinkedValues(valueId) });
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const save = async (row: AnalyticsLinkedValue, next: string | null) => {
    setErrors((prev) => ({ ...prev, [row.field_id]: '' }));
    const body = !next ? null : row.field === 'run_build' ? { run_build: next as AnalyticsRunBuild } : { target_category_id: next };
    try {
      queryClient.setQueryData(key, await setAnalyticsValueLinkedValue(valueId, row.field_id, body));
      onSaved();
    } catch (e) {
      setErrors((prev) => ({ ...prev, [row.field_id]: getApiErrorMessage(e, t, t('analytics.messages.linkedValueSaveFailed')) }));
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };

  if (rows.length === 0) return null;
  return (
    <PropertyGroup>
      {rows.map((row) => {
        const label = linkedFieldLabel(t, axes, row);
        const error = errors[row.field_id] || undefined;
        return row.field === 'run_build' ? (
          <PropertyRow key={row.field_id} label={label}>
            <TextField
              select
              variant="standard"
              value={row.run_build ?? ''}
              onChange={(e) => void save(row, e.target.value || null)}
              SelectProps={{ displayEmpty: true, SelectDisplayProps: { 'aria-label': label } as React.HTMLAttributes<HTMLDivElement> }}
              sx={drawerSelectSx}
              disabled={disabled}
              error={!!error}
              helperText={error}
            >
              <MenuItem value="" sx={drawerMenuItemSx}>{t('common:selects.notSet')}</MenuItem>
              <MenuItem value="run" sx={drawerMenuItemSx}>{t('ops:opex.runBuild.run')}</MenuItem>
              <MenuItem value="build" sx={drawerMenuItemSx}>{t('ops:opex.runBuild.build')}</MenuItem>
            </TextField>
          </PropertyRow>
        ) : (
          <LinkedDimensionRow key={row.field_id} row={row} holds={holds} label={label} disabled={disabled} error={error} onChange={(next) => void save(row, next)} />
        );
      })}
    </PropertyGroup>
  );
}

/**
 * A linked value of a dimension: its active values with a search. A value held then disabled stays
 * shown, its state in a hint beside the label.
 */
function LinkedDimensionRow({ row, holds, label, disabled, error, onChange }: {
  row: AnalyticsLinkedValue;
  /** The line types that can hold the value. */
  holds: LineType[];
  label: string;
  disabled: boolean;
  error?: string;
  onChange: (next: string | null) => void;
}) {
  const { t } = useTranslation(['master-data', 'common']);
  const targetId = row.target_category_id;
  // The line types the value goes on where its linked value is never proposed (it is for the other type only).
  const excluded = row.not_proposed_to ?? [];
  const notProposed = excluded.length === 0 ? null
    : holds.some((lineType) => !excluded.includes(lineType))
      ? t(`analytics.linkedValues.notProposed.${excluded[0]}`)
      : t('analytics.linkedValues.notProposed.all');
  const hints = [row.target_category_active === false ? t('errors:ANALYTICS_LINK_VALUE_INACTIVE') : null, notProposed].filter(Boolean);
  return (
    <PropertyRow label={label} hint={hints.length > 0 ? hints.join(' ') : undefined}>
      {row.target_axis_id && (
        <AnalyticsCategorySelect
          axisId={row.target_axis_id}
          label={label}
          hideLabel
          value={targetId}
          selectedOption={targetId ? { id: targetId, name: row.target_category_name ?? '' } : null}
          onChange={onChange}
          disabled={disabled}
          error={!!error}
          helperText={error}
        />
      )}
    </PropertyRow>
  );
}

/** "The Nature dimension is for OPEX lines only.", or null when the dimension is used for both types. */
function dimensionUsageHint(t: TFunction, axis: Pick<AnalyticsAxis, 'applies_to'>, dimensionLabel: string): string | null {
  const usage = parseLineTypeUsage(axis.applies_to);
  return usage ? t(`analytics.hints.valueDimensionAppliesTo.${usage}`, { dimension: dimensionLabel }) : null;
}

/** The type a value of this dimension cannot be restricted to: the one a restricted dimension leaves out. */
function excludedLineType(axis: Pick<AnalyticsAxis, 'applies_to'> | undefined): LineType | null {
  const usage = parseLineTypeUsage(axis?.applies_to);
  if (!usage) return null;
  return usage === 'opex' ? 'capex' : 'opex';
}

/**
 * "Used for" of a value: which lines may choose it. Under a dimension restricted to one type, a
 * line says so and the other type cannot be chosen; both types and the dimension's own type stay
 * open, so a redundant restriction can be cleared before the dimension changes type. When lines of the other type
 * hold the value, they keep and show it: one line counts them, with a link opening them in the OPEX
 * or CAPEX list in a new tab (every status, filtered on this value, as a one-off view). That line
 * shows only while the dimension is enabled and shows on those lines.
 */
function ValueAppliesToRow({
  value,
  axis,
  dimensionLabel,
  disabled,
  error,
  onChange,
}: {
  value: AnalyticsValueDetail;
  axis: AnalyticsAxis | undefined;
  dimensionLabel: string;
  disabled: boolean;
  error?: string;
  onChange: (appliesTo: LineType | null) => void;
}) {
  const { t } = useTranslation(['master-data']);
  const appliesTo = parseLineTypeUsage(value.applies_to);
  const dimensionHint = axis ? dimensionUsageHint(t, axis, dimensionLabel) : null;
  const excluded = excludedLineType(axis);
  const conflict = lineTypeUsageConflict(appliesTo, { opex: value.opex_count ?? 0, capex: value.capex_count ?? 0 });
  const shownConflict = conflict && axis && isAnalyticsActive(axis) && axisAppliesTo(axis, conflict.scope) ? conflict : null;
  const link = shownConflict && axis
    ? oneOffListLink(shownConflict.scope, { [analyticsFieldKey(axis.id)]: keepValues([value.name]) })
    : null;
  return (
    <PropertyRow label={t('shared.lineTypeUsage.label')} hint={dimensionHint ?? undefined}>
      <LineTypeUsageSelect
        value={appliesTo}
        label={t('shared.lineTypeUsage.label')}
        disabled={disabled}
        excluded={excluded}
        error={error}
        onChange={(next) => {
          if (next !== appliesTo) onChange(next);
        }}
      />
      {shownConflict && link && (
        <LineTypeUsageConflictNote testId="analytics-value-applies-to-conflict">
          {t(`analytics.valueAppliesToConflict.${shownConflict.scope}`, { count: shownConflict.count })}{' '}
          <ListLinkAnchor link={link}>{t('analytics.showLines')}</ListLinkAnchor>
        </LineTypeUsageConflictNote>
      )}
    </PropertyRow>
  );
}
