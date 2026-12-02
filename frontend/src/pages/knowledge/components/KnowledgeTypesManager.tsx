import React from 'react';
import { Box, IconButton, Stack, TextField, Tooltip, Typography, Checkbox } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { KanapDialog } from '../../../components/design';
import { SettingsHistoryButton } from '../../../components/history/SettingsHistoryButton';
import InfoHint from '../../../components/workspace/InfoHint';
import CatalogUsageDialog from '../../../components/settings/CatalogUsageDialog';
import { SettingsSaveStatus } from '../../../components/settings/SettingsPage';
import { useSettingsAutosave, type SettingsAutosave } from '../../../components/settings/useSettingsAutosave';
import { useRequestedValues, type RequestedValues } from '../../../components/settings/useRequestedValues';
import { autosaveErrorMessage, isTransientSaveFailure } from '../../../hooks/useAutosave';
import { useFieldDraft } from '../../../hooks/useFieldDraft';
import { tableCellFieldSx, tableCellTextFieldSx, tealLinkSx } from '../../../theme/formSx';
import type { CatalogUsage } from '../../../services/itOpsSettings';
import type { Theme } from '@mui/material/styles';

type DocumentTypeItem = {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  is_system: boolean;
  is_default: boolean;
  display_order: number;
  system_key?: string | null;
};

type TypeChange = Partial<Pick<DocumentTypeItem, 'name' | 'description' | 'is_active' | 'display_order'>>;

/**
 * The description Kadratis ships with each built-in type (the default type, then the types of the
 * documents kept on records, by their key), and the text that shows it in the language of the person.
 */
const SHIPPED_DESCRIPTIONS: Record<string, { source: string; key: string }> = {
  default: { source: 'Default fallback document type', key: 'default' },
  'application-overview': { source: 'Managed document type for application overview descriptions', key: 'applicationOverview' },
  integrated_request_purpose: { source: 'Managed document type for request purpose integrated docs', key: 'requestPurpose' },
  integrated_request_risks_mitigations: { source: 'Managed document type for request risks and mitigations integrated docs', key: 'requestRisksMitigations' },
  integrated_project_purpose: { source: 'Managed document type for project purpose integrated docs', key: 'projectPurpose' },
  integrated_interface_specification: { source: 'Managed document type for interface specification integrated docs', key: 'interfaceSpecification' },
  integrated_incident_review: { source: 'Managed document type for incident review integrated docs', key: 'incidentReview' },
};

function shippedDescriptionOf(item: DocumentTypeItem | null) {
  if (!item?.is_system) return null;
  return SHIPPED_DESCRIPTIONS[item.is_default ? 'default' : item.system_key ?? ''] ?? null;
}

const TYPES_KEY = ['knowledge-types'];
/** The key of a row added in the dialog, before and after the server creates it. */
const NEW_ROW_PREFIX = 'new-';

const headSx = { textAlign: 'left', fontSize: 11, fontWeight: 500, color: 'kanap.text.secondary', px: 1, py: 0.75, whiteSpace: 'nowrap' } as const;
const cellSx = (theme: Theme) => ({
  px: 1,
  py: 0.5,
  fontSize: 13,
  color: 'kanap.text.primary',
  verticalAlign: 'top',
  borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
});
const textCellSx = { ...tableCellTextFieldSx, width: '100%' } as const;
const numberCellSx = { ...tableCellFieldSx, width: '100%' } as const;
const errorLineSx = { fontSize: 12, color: 'kanap.danger', mt: 0.25 } as const;
const quietSx = { fontSize: 12, color: 'kanap.text.tertiary' } as const;
/** Name, description, order, stop offering, delete: fixed, so a refusal wraps in its cell. */
const COLUMN_WIDTHS = ['32%', undefined, 88, 128, 40] as const;

type Props = {
  open: boolean;
  onClose: () => void;
};

/**
 * Manage types, on the templates library: the document types as a list of values, each field saved
 * by itself. Closing sends what waits first; the dialog is mounted while it shows, so each opening
 * starts from the stored types.
 */
export default function KnowledgeTypesManager({ open, onClose }: Props) {
  const [mounted, setMounted] = React.useState(open);
  if (open && !mounted) setMounted(true);
  if (!mounted) return null;
  return <TypesDialog open={open} onClose={onClose} onExited={() => setMounted(false)} />;
}

function TypesDialog({ open, onClose, onExited }: Props & { onExited: () => void }) {
  const { t } = useTranslation(['knowledge', 'common']);
  const qc = useQueryClient();
  const requested = useRequestedValues();
  const { data, isLoading, error } = useQuery({
    queryKey: TYPES_KEY,
    queryFn: async () => (await api.get('/knowledge-types')).data as DocumentTypeItem[],
  });
  const types = React.useMemo(() => data ?? [], [data]);

  // Rows added in the dialog stay at the bottom, under their own key, once the server created them.
  const [added, setAdded] = React.useState<string[]>([]);
  const [createdIds, setCreatedIds] = React.useState<Record<string, string>>({});
  const createdIdsRef = React.useRef(createdIds);
  const [focusKey, setFocusKey] = React.useState<string | null>(null);
  const [inUse, setInUse] = React.useState<{ key: string; name: string; usage: CatalogUsage } | null>(null);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  // The refusals on screen: those of the rows still in the list (a type deleted takes its own away).
  const shownKeys = new Set([...types.map((item) => item.id), ...added]);
  const autosave = useSettingsAutosave({ refusalShown: (field) => shownKeys.has(field.slice(0, field.lastIndexOf('.'))) });

  // Read when a save runs: a row added a moment ago may have been created by the save before it.
  const idOf = React.useCallback((key: string): string | null => (
    createdIdsRef.current[key] ?? (key.startsWith(NEW_ROW_PREFIX) ? null : key)
  ), []);

  const patchCache = React.useCallback((id: string, change: TypeChange) => {
    qc.setQueryData<DocumentTypeItem[]>(TYPES_KEY, (rows) => rows?.map((row) => (row.id === id ? { ...row, ...change } : row)));
  }, [qc]);

  // Only the fields sent are taken from the answer: a choice still waiting keeps its value on screen.
  const send = React.useCallback(async (key: string, change: TypeChange): Promise<void> => {
    const id = idOf(key);
    if (id) {
      const saved = (await api.patch(`/knowledge-types/${id}`, change)).data as DocumentTypeItem;
      const sent = Object.fromEntries(Object.keys(change).map((field) => [field, saved[field as keyof TypeChange]])) as TypeChange;
      patchCache(id, sent);
      return;
    }
    const created = (await api.post('/knowledge-types', change)).data as DocumentTypeItem;
    createdIdsRef.current = { ...createdIdsRef.current, [key]: created.id };
    setCreatedIds(createdIdsRef.current);
    qc.setQueryData<DocumentTypeItem[]>(TYPES_KEY, (rows) => [...(rows ?? []), created]);
  }, [idOf, patchCache, qc]);

  const chooseActive = React.useCallback((key: string, active: boolean) => {
    const id = idOf(key);
    if (!id) return;
    const stored = qc.getQueryData<DocumentTypeItem[]>(TYPES_KEY)?.find((row) => row.id === id)?.is_active ?? !active;
    patchCache(id, { is_active: active });
    autosave.choose(`${key}.active`, async () => {
      try {
        await send(key, { is_active: active });
      } catch (failure) {
        // Refused: the stored choice shows again. A save the busy server put off keeps the choice.
        if (!isTransientSaveFailure(failure)) patchCache(id, { is_active: stored });
        throw failure;
      }
    });
  }, [autosave, idOf, patchCache, qc, send]);

  const createdSet = React.useMemo(() => new Set(Object.values(createdIds)), [createdIds]);
  const rows = React.useMemo(() => [
    ...types.filter((item) => !createdSet.has(item.id)).map((item) => ({ key: item.id, item })),
    ...added.map((key) => ({ key, item: types.find((item) => item.id === createdIds[key]) ?? null })),
  ], [added, createdIds, createdSet, types]);

  const nameTaken = React.useCallback((name: string, key: string) => {
    const id = idOf(key);
    const lower = name.toLowerCase();
    return types.some((item) => item.id !== id && item.name.toLowerCase() === lower);
  }, [idOf, types]);

  const addRow = () => {
    const key = `${NEW_ROW_PREFIX}${Math.random().toString(36).slice(2, 10)}`;
    setAdded((current) => [...current, key]);
    setFocusKey(key);
  };

  const dropAdded = (key: string) => setAdded((current) => current.filter((other) => other !== key));

  const remove = async (key: string, name: string) => {
    setDeleteError(null);
    // A name not sent yet is dropped. What waits or is on its way goes first, so the delete never
    // races a save of the same row (a row being created gets its id).
    if (!idOf(key)) autosave.type(`${key}.name`, null);
    await autosave.flush();
    const id = idOf(key);
    if (!id) {
      dropAdded(key);
      return;
    }
    try {
      await api.delete(`/knowledge-types/${id}`);
      qc.setQueryData<DocumentTypeItem[]>(TYPES_KEY, (current) => current?.filter((row) => row.id !== id));
      dropAdded(key);
    } catch (failure) {
      const usage = documentsUsage(failure);
      if (usage) setInUse({ key, name, usage });
      else setDeleteError(getApiErrorMessage(failure, t, t('typesManager.messages.deleteFailed')));
    }
  };

  // Close and Escape send what waits first; a refused save keeps the dialog open, its refusal under its field.
  const close = async () => {
    if (!(await autosave.flush())) return;
    void qc.invalidateQueries({ queryKey: TYPES_KEY });
    void qc.invalidateQueries({ queryKey: ['knowledge'] });
    onClose();
  };

  const kept = autosave.error ? autosaveErrorMessage(autosave.error, t, t('typesManager.messages.saveFailed')) : null;

  return (
    <KanapDialog
      open={open}
      title={t('dialogs.manageTypes.title')}
      onClose={() => void close()}
      onExited={onExited}
      onSave={() => undefined}
      showSave={false}
      cancelLabel={t('common:buttons.close')}
      footerLeft={(
        <Stack direction="row" alignItems="center" spacing={1}>
          <SettingsHistoryButton pageId="knowledge.types" />
          <SettingsSaveStatus status={autosave.status} />
        </Stack>
      )}
      sx={{ maxWidth: 880 }}
    >
      {isLoading ? (
        <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t('common:status.loading')}</Typography>
      ) : error ? (
        <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>
          {getApiErrorMessage(error, t, t('typesManager.messages.loadFailed'))}
        </Typography>
      ) : (
        <Stack spacing={1}>
          <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <colgroup>
              {COLUMN_WIDTHS.map((width, index) => <col key={index} style={width === undefined ? undefined : { width }} />)}
            </colgroup>
            <thead>
              <tr>
                <Box component="th" sx={headSx}>
                  <Stack direction="row" alignItems="center" spacing={0.5} component="span">
                    <span>{t('typesManager.columns.name')}</span>
                    <InfoHint text={t('typesManager.hint')} />
                  </Stack>
                </Box>
                <Box component="th" sx={headSx}>{t('typesManager.columns.description')}</Box>
                <Box component="th" sx={headSx}>{t('typesManager.columns.order')}</Box>
                <Box component="th" sx={headSx}>{t('typesManager.columns.stopOffering')}</Box>
                <Box component="th" sx={headSx} />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ key, item }) => (
                <TypeRow
                  key={key}
                  rowKey={key}
                  item={item}
                  autosave={autosave}
                  requested={requested}
                  send={send}
                  nameTaken={nameTaken}
                  focusName={focusKey === key}
                  onFocused={() => setFocusKey(null)}
                  onActive={(active) => chooseActive(key, active)}
                  onDelete={(name) => void remove(key, name)}
                />
              ))}
              {rows.length === 0 && (
                <tr>
                  <Box component="td" colSpan={5} sx={(theme) => ({ ...cellSx(theme), color: 'kanap.text.secondary' })}>
                    {t('typesManager.empty')}
                  </Box>
                </tr>
              )}
            </tbody>
          </Box>
          <Box>
            <Box component="button" type="button" onClick={addRow} sx={tealLinkSx}>{t('typesManager.add')}</Box>
          </Box>
          {(deleteError || kept) && (
            <Typography role="alert" sx={errorLineSx}>{deleteError ?? kept}</Typography>
          )}
        </Stack>
      )}
      {inUse && (
        // React events bubble through portals: the usage dialog's submit must not reach this dialog's form.
        <div onSubmit={(event) => event.stopPropagation()}>
          <CatalogUsageDialog
            open
            name={inUse.name}
            usage={inUse.usage}
            onRetire={() => {
              chooseActive(inUse.key, false);
              setInUse(null);
            }}
            onClose={() => setInUse(null)}
          />
        </div>
      )}
    </KanapDialog>
  );
}

/** The documents that hold a type, from the server's refusal of its delete; null for another refusal. */
function documentsUsage(failure: unknown): CatalogUsage | null {
  const data = (failure as { response?: { status?: number; data?: { code?: unknown; usages?: unknown } } } | null)?.response;
  if (data?.status !== 409 || data.data?.code !== 'RECORD_USED_BY') return null;
  const usages = Array.isArray(data.data.usages) ? data.data.usages as Array<{ type?: unknown; total?: unknown }> : [];
  const count = usages.filter((usage) => usage.type === 'documents').reduce((sum, usage) => sum + Number(usage.total ?? 0), 0);
  return { total: count, usage: [{ record: 'documents', count }] };
}

type TypeRowProps = {
  rowKey: string;
  /** Null for a row added in the dialog that the server has not created yet. */
  item: DocumentTypeItem | null;
  autosave: SettingsAutosave;
  /** The values asked of the server: a text typed is compared with the one it holds or was last asked for. */
  requested: RequestedValues;
  send: (key: string, change: TypeChange) => Promise<void>;
  nameTaken: (name: string, key: string) => boolean;
  focusName: boolean;
  onFocused: () => void;
  onActive: (active: boolean) => void;
  onDelete: (name: string) => void;
};

/** One type: its name, description and order saved as they are typed, Stop offering saved when ticked. */
/** A text as the server stores it: trimmed. */
const trimmed = (text: string) => text.trim();
/** An order as the server stores it, when it is one. */
const orderForm = (text: string) => {
  const next = Number(text);
  return text.trim() !== '' && Number.isInteger(next) && next >= 0 ? String(next) : text;
};

function TypeRow({ rowKey, item, autosave, requested, send, nameTaken, focusName, onFocused, onActive, onDelete }: TypeRowProps) {
  const { t } = useTranslation(['knowledge', 'common']);
  const storedName = item?.name ?? '';
  // A built-in type shows its shipped description in the language of the person until the
  // organisation rewrites it; typing that text back gives the type its shipped description again.
  const shipped = shippedDescriptionOf(item);
  const shippedText = shipped ? t(`typesManager.shippedDescriptions.${shipped.key}`) : null;
  const storedDescription = shipped && item?.description === shipped.source ? shippedText ?? '' : item?.description ?? '';
  const storedOrder = String(item?.display_order ?? 0);
  const name = useFieldDraft(storedName, trimmed);
  const description = useFieldDraft(storedDescription, trimmed);
  const order = useFieldDraft(storedOrder, orderForm);
  const nameRef = React.useRef<HTMLInputElement | null>(null);
  const errorIds = { name: React.useId(), description: React.useId(), order: React.useId(), active: React.useId() };

  // Read when a field is left: the text then in it.
  const drafts = React.useRef({ name: name.draft, description: description.draft, order: order.draft });
  drafts.current = { name: name.draft, description: description.draft, order: order.draft };

  React.useEffect(() => {
    if (!focusName) return;
    nameRef.current?.focus();
    onFocused();
  }, [focusName, onFocused]);

  const field = (part: string) => `${rowKey}.${part}`;
  const created = !!item;
  const builtIn = !!item?.is_system;
  const label = item?.name ?? '';

  /**
   * A save of one text field, asking the server for `asked` (the field's value as compared with
   * `held`): refused, the stored value shows again (unless typed since).
   */
  const textSave = (part: 'name' | 'description' | 'order', value: string, asked: string, change: TypeChange, draft: { revert: (refused?: string) => void }) => async () => {
    try {
      await requested.send(field(part), asked, () => send(rowKey, change));
    } catch (failure) {
      // A row not created yet has no stored value: the name typed stays, with its refusal.
      if (!isTransientSaveFailure(failure) && created) draft.revert(value);
      throw failure;
    }
  };

  const trimmedName = name.draft.trim();
  const nameIssue = trimmedName === storedName
    ? null
    : !trimmedName ? (created ? t('common:enumEditor.nameRequired') : null)
      : nameTaken(trimmedName, rowKey) ? t('common:enumEditor.nameExists') : null;

  const onName = (value: string) => {
    name.setDraft(value);
    const next = value.trim();
    const refused = !next || nameTaken(next, rowKey);
    autosave.type(field('name'), refused || next === requested.held(field('name'), storedName)
      ? null
      : textSave('name', value, next, { name: next }, name));
  };

  const onDescription = (value: string) => {
    description.setDraft(value);
    const next = value.trim();
    autosave.type(field('description'), next === requested.held(field('description'), storedDescription)
      ? null
      : textSave('description', value, next, { description: shipped && next === shippedText ? shipped.source : next || null }, description));
  };

  const onOrder = (value: string) => {
    order.setDraft(value);
    const next = Number(value);
    const valid = value.trim() !== '' && Number.isInteger(next) && next >= 0;
    autosave.type(field('order'), !valid || String(next) === requested.held(field('order'), storedOrder)
      ? null
      : textSave('order', value, String(next), { display_order: next }, order));
  };

  const refusal = (part: string) => {
    const failure = autosave.errorOf(field(part));
    return failure ? getApiErrorMessage(failure, t, t('typesManager.messages.saveFailed')) : null;
  };
  const nameError = nameIssue ?? refusal('name');
  const descriptionError = refusal('description');
  const orderError = refusal('order');
  const activeError = refusal('active');
  const aria = (error: string | null, id: string) => (error ? { 'aria-describedby': id, 'aria-invalid': true as const } : {});
  const errorLine = (error: string | null, id: string) => (error ? <Typography id={id} sx={errorLineSx}>{error}</Typography> : null);
  const deletable = !builtIn && !item?.is_default;
  // A built-in type is always offered: no box, except on one an earlier version let the
  // organisation retire, so it can be offered again.
  const retirable = !builtIn || !item?.is_active;

  return (
    <tr>
      <Box component="td" sx={cellSx}>
        {builtIn ? (
          <Stack direction="row" spacing={1} alignItems="baseline" sx={{ py: 0.5 }}>
            <Typography sx={{ fontSize: 13, color: 'kanap.text.primary' }}>{item?.name}</Typography>
            <Typography sx={quietSx}>{t('typesManager.flags.builtIn')}</Typography>
            {item?.is_default && <Typography sx={quietSx}>{t('typesManager.flags.default')}</Typography>}
          </Stack>
        ) : (
          <>
            <Stack direction="row" spacing={1} alignItems="center">
              <TextField
                variant="standard"
                size="small"
                value={name.draft}
                inputRef={nameRef}
                onChange={(event) => onName(event.target.value)}
                onFocus={name.onFocus}
                onBlur={() => {
                  name.onBlur();
                  autosave.commit();
                }}
                error={!!nameError}
                inputProps={{
                  'aria-label': created ? t('typesManager.fieldOf.name', { name: label }) : t('typesManager.fieldOf.newName'),
                  ...aria(nameError, errorIds.name),
                }}
                sx={textCellSx}
              />
              {item?.is_default && <Typography sx={quietSx}>{t('typesManager.flags.default')}</Typography>}
            </Stack>
            {errorLine(nameError, errorIds.name)}
          </>
        )}
      </Box>
      <Box component="td" sx={cellSx}>
        <TextField
          variant="standard"
          size="small"
          value={description.draft}
          disabled={!created}
          onChange={(event) => onDescription(event.target.value)}
          onFocus={description.onFocus}
          onBlur={() => {
            description.onBlur();
            autosave.commit();
          }}
          error={!!descriptionError}
          inputProps={{ 'aria-label': t('typesManager.fieldOf.description', { name: label }), ...aria(descriptionError, errorIds.description) }}
          sx={textCellSx}
        />
        {errorLine(descriptionError, errorIds.description)}
      </Box>
      <Box component="td" sx={cellSx}>
        <TextField
          variant="standard"
          size="small"
          type="number"
          value={order.draft}
          disabled={!created}
          onChange={(event) => onOrder(event.target.value)}
          onFocus={order.onFocus}
          onBlur={() => {
            order.onBlur();
            // An empty or invalid order is never sent: the stored one shows again.
            const next = Number(drafts.current.order);
            if (drafts.current.order.trim() === '' || !Number.isInteger(next) || next < 0) order.setDraft(storedOrder);
            autosave.commit();
          }}
          error={!!orderError}
          inputProps={{ min: 0, step: 1, 'aria-label': t('typesManager.fieldOf.order', { name: label }), ...aria(orderError, errorIds.order) }}
          sx={numberCellSx}
        />
        {errorLine(orderError, errorIds.order)}
      </Box>
      <Box component="td" sx={cellSx}>
        {retirable && (
          <Checkbox
            size="small"
            checked={!!item && !item.is_active}
            disabled={!created || !!item?.is_default}
            onChange={(event) => onActive(!event.target.checked)}
            inputProps={{ 'aria-label': t('typesManager.fieldOf.stopOffering', { name: label }), ...aria(activeError, errorIds.active) }}
            sx={{ p: 0.5 }}
          />
        )}
        {errorLine(activeError, errorIds.active)}
      </Box>
      <Box component="td" sx={(theme) => ({ ...cellSx(theme), textAlign: 'right' })}>
        {deletable && (
          <Tooltip title={t('common:buttons.delete')}>
            <IconButton
              size="small"
              aria-label={t('typesManager.delete', { name: label || t('typesManager.fieldOf.newName') })}
              onClick={() => onDelete(label)}
              sx={{ width: 26, height: 26, color: 'kanap.text.secondary' }}
            >
              <DeleteOutlineIcon sx={{ fontSize: 17 }} />
            </IconButton>
          </Tooltip>
        )}
      </Box>
    </tr>
  );
}
