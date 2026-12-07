import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Checkbox, CircularProgress, FormControlLabel, IconButton, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import BackspaceOutlined from '@mui/icons-material/BackspaceOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { KanapDialog, PropertyRow } from '../design';
import { reportFilterMenuProps } from '../reports/ReportLayout';
import { drawerMenuItemSx, drawerSelectSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import type { BulkEditFamily } from './bulkSelection';

/** A picker of the dialog: the value, or null (nothing picked); `disabled` while the change is written. */
export type BulkEditPickerProps = { value: string | null; onChange: (next: string | null) => void; label: string; disabled: boolean };

/**
 * One field a list changes in bulk, declared by the list (lot F1 of 26.11.8): its label, its value
 * picker, whether it may be emptied, and how its value goes into the route's `changes`.
 */
export type BulkEditField = {
  key: string;
  label: string;
  /**
   * A choice made before the value, which the value picker depends on: the dimension of a dimension
   * value, the company whose chart of accounts lists the accounts. Changing it drops the value.
   */
  first?: {
    label: string;
    render: (props: BulkEditPickerProps) => React.ReactNode;
    /** The choice names what changed in the outcome's reminder (a dimension), in place of the field. */
    namesField?: boolean;
  };
  /** The value may be emptied (with `first`, for that choice): the dialog offers "Empty" beside the picker. */
  optional: boolean | ((first: string) => boolean);
  /** The value picker; `first`, the choice made before it (the picker is shown once it is made). */
  render: (props: BulkEditPickerProps & { first: string | null }) => React.ReactNode;
  /** The route's `changes` for the value (null: the field emptied). */
  changes: (value: string | null, first: string | null) => Record<string, unknown>;
};

/**
 * The count of a dry run (`common/bulk-edit/bulk-edit.ts`). `to_check`: the rows that will change and
 * be to check, for a list that has the column (budget lines); absent elsewhere, or past the count's limit.
 */
type BulkCount = { rows: number; changes: number; unchanged: number; refused: Record<string, number>; as_of: string; fingerprint?: string; to_check?: { rows: number }; linked_values?: LinkedCounts };
/**
 * Budget lines: per check, the rows whose linked fields will hold another value than the new value
 * proposes (`run_build`: Run or build; `linked_values`: a dimension). The write's `update_linked_values`
 * replaces them; absent when none, and elsewhere.
 */
type LinkedCounts = { run_build: number; linked_values: number };
/**
 * The answer of the write. `to_check`: the written rows the list's "To check" column will show, for a
 * list that has one (budget lines); absent elsewhere.
 */
export type BulkEditWriteResult = { rows: number; changed: number; unchanged: number; refused: Record<string, number>; to_check?: { rows: number } };

/**
 * Counting or writing 5,000 rows takes about a minute, past the client's usual 120 s ceiling on a busy
 * server; no retry. The production proxy answers by itself after about 100 s (524) while the server
 * goes on: that answer, like a time out, does not say the change failed (`noAnswerStatus`).
 */
export const BULK_EDIT_TIMEOUT_MS = 300_000;

/**
 * An answer of a proxy rather than of the route (bad gateway, gateway time out, the 524 of a time
 * out at the proxy, a 503 without a code of the API): the server may still finish the change.
 */
function proxyAnswered(failure: any): boolean {
  const status = failure?.response?.status;
  if (status === 502 || status === 504 || status === 524) return true;
  return status === 503 && !failure?.response?.data?.code;
}

/** One count asked: the body counted and its turn (a new value, or the count asked again, is a new turn). */
type CountRequest = { key: string; body: Record<string, unknown>; turn: number };
/** A count's answer, for the request it answers. */
type CountOutcome = { key: string; turn: number; data?: BulkCount; error?: unknown };

/** The value of the dialog: nothing picked yet (null), a value, or the field emptied. */
type Picked = { value: string | null } | null;

const statusSx = { fontSize: 13, color: 'kanap.text.secondary' } as const;
const quietSx = { fontSize: 12, color: 'kanap.text.tertiary' } as const;
// The pickers draw their own label: hidden here, the row carries it.
const hideInnerLabelSx = { flex: 1, minWidth: 0, '& .MuiInputLabel-root': { display: 'none' }, '& .MuiFormControl-root': { m: 0 } } as const;

/**
 * The text a picker shows for its value (the label of an autocomplete's input, the shown item of a
 * select): the outcome names the value as the person picked it, whatever the list's pickers are.
 */
function shownText(box: HTMLElement | null): string {
  if (!box) return '';
  const input = box.querySelector<HTMLInputElement>('input:not([type="hidden"]):not([aria-hidden="true"])');
  if (input?.value) return input.value.trim();
  return box.querySelector('[role="combobox"]')?.textContent?.trim() ?? '';
}

/** The rows that already held the value, and the refused ones by reason: shared by the count and the outcome. */
function OtherRows({ unchanged, refused }: { unchanged: number; refused: Record<string, number> }) {
  const { t } = useTranslation('common');
  const reasons = Object.entries(refused).filter(([, n]) => n > 0);
  const total = refusalTotal(refused);
  return (
    <>
      {unchanged > 0 && <Typography sx={quietSx}>{t('bulkEdit.unchanged', { count: unchanged })}</Typography>}
      {total > 0 && (
        <>
          <Typography sx={statusSx}>{t('bulkEdit.refused', { count: total })}</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2 }}>
            {reasons.map(([code, n]) => (
              <Typography component="li" key={code} sx={quietSx} data-refusal={code}>
                {t('bulkEdit.refusal', { reason: t(`bulkEdit.refusals.${code}`, { defaultValue: t('bulkEdit.refusals.other') }), count: n })}
              </Typography>
            ))}
          </Box>
        </>
      )}
    </>
  );
}

const refusalTotal = (refused: Record<string, number> | undefined) => Object.values(refused ?? {}).reduce((sum, n) => sum + n, 0);

/**
 * "Change the selection" of a list: a field, then its value (for a dimension, the dimension then the
 * value); a dry run counts the rows that will change, those that already hold the value and the
 * refused ones by reason, each time the value changes; the write sends back the count's `as_of`,
 * `expected_rows` and `fingerprint`. The rows: `selection`, the body part of `useBulkSelection`. Once written, the
 * dialog stays on the write's outcome (rows changed, already holding the value, refused by reason)
 * with Close alone, and `onDone` reloads the list behind it.
 */
export default function BulkEditDialog({ open, onClose, endpoint, selection, fields, onDone, family }: {
  open: boolean;
  onClose: () => void;
  /** The bulk route (`/budget-lines/bulk-update`). */
  endpoint: string;
  /** What the rows are, for the texts that name them ("3 applications will change"); none: rows. */
  family?: BulkEditFamily;
  selection: Record<string, unknown>;
  fields: BulkEditField[];
  onDone: (result: BulkEditWriteResult) => void;
}) {
  const { t } = useTranslation('common');
  const [fieldKey, setFieldKey] = useState('');
  const [first, setFirst] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Once written: the write's answer and the change as picked ("Supplier: Acme"), until closed.
  const [written, setWritten] = useState<{ result: BulkEditWriteResult; applied: string } | null>(null);
  const firstBoxRef = useRef<HTMLDivElement | null>(null);
  const valueBoxRef = useRef<HTMLDivElement | null>(null);
  const outcomeRef = useRef<HTMLDivElement | null>(null);
  // Each opening starts afresh, on the first field with nothing picked. Reset while rendering the
  // opening, before any effect: an effect would let the count of the opening read the value of the
  // previous one, and count it for nothing.
  const [openedAt, setOpenedAt] = useState(false);
  if (open !== openedAt) {
    setOpenedAt(open);
    if (open) {
      setFieldKey(fields[0]?.key ?? '');
      setFirst(null);
      setPicked(null);
      setError(null);
      setWritten(null);
    }
  }
  // The outcome takes the focus to its Close button: Enter closes, as Escape does.
  useEffect(() => {
    if (written) outcomeRef.current?.closest('form')?.querySelector<HTMLButtonElement>('button[type="submit"]')?.focus();
  }, [written]);

  const field = fields.find((f) => f.key === fieldKey) ?? null;
  const firstMade = !field?.first || first != null;
  const optional = !!field && firstMade && (typeof field.optional === 'function' ? field.optional(first ?? '') : field.optional);
  const changes = useMemo(
    () => (field && firstMade && picked && (picked.value != null || optional) ? field.changes(picked.value, first) : null),
    [field, first, firstMade, optional, picked],
  );
  const body = useMemo(() => (changes ? { ...selection, changes } : null), [changes, selection]);
  const bodyKey = body ? JSON.stringify(body) : null;
  // "Update them": the linked fields the change leaves different are replaced too. Each new change asks again.
  const [updateLinked, setUpdateLinked] = useState(false);
  useEffect(() => { setUpdateLinked(false); }, [bodyKey]);

  // One count at a time: a count holds the rows it reaches until it ends, and a second one would wait
  // for them. A value picked meanwhile waits; when the count ends, only the last value picked is
  // counted (the ones between are dropped), and a count of another value than the one shown is never
  // shown. Counted once a value is picked, again at each new value (never on a search typed).
  const [counted, setCounted] = useState<CountOutcome | null>(null);
  const wantedRef = useRef<CountRequest | null>(null);
  const inFlightRef = useRef(false);
  const turnRef = useRef(0);
  const runCount = useCallback((request: CountRequest) => {
    inFlightRef.current = true;
    api.post<BulkCount>(endpoint, { ...request.body, dry_run: true }, { timeout: BULK_EDIT_TIMEOUT_MS }).then(
      (res) => ({ key: request.key, turn: request.turn, data: res.data }),
      (error: unknown) => ({ key: request.key, turn: request.turn, error }),
    ).then((outcome: CountOutcome) => {
      inFlightRef.current = false;
      const wanted = wantedRef.current;
      if (!wanted) return;
      if (wanted.turn === outcome.turn) setCounted(outcome);
      else runCount(wanted);
    });
  }, [endpoint]);
  /** Asks a count of the value shown, now or once the count in flight ends. */
  const askCount = useCallback((request: Omit<CountRequest, 'turn'> | null) => {
    setCounted(null);
    if (!request) {
      wantedRef.current = null;
      return;
    }
    turnRef.current += 1;
    wantedRef.current = { ...request, turn: turnRef.current };
    if (!inFlightRef.current) runCount(wantedRef.current);
  }, [runCount]);
  useEffect(() => {
    // Once written, nothing more to count: the list clears its selection behind the outcome.
    askCount(open && !written && body && bodyKey ? { key: bodyKey, body } : null);
    // The body by its key: a new object of the same content counts nothing again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, written, bodyKey, askCount]);
  const recount = () => {
    if (body && bodyKey) askCount({ key: bodyKey, body });
  };
  // The count of the value shown, and of the latest turn only.
  const shown = counted && bodyKey != null && counted.key === bodyKey && counted.turn === wantedRef.current?.turn ? counted : null;
  const counting = body != null && !shown;
  const countError = shown?.error as any;
  const countFailed = !!shown && shown.error !== undefined;
  const tooMany = countFailed && countError?.response?.data?.code === 'bulk_too_many';
  // A change the route refuses as a whole (a value that names nothing, a disabled cost center), or
  // another operation of the list running (409 `operation_running`): its reason.
  const refusedChange = countFailed && !tooMany && [400, 409].includes(countError?.response?.status)
    ? getApiErrorMessage(countError, t, t('bulkEdit.countFailed', { context: family }))
    : null;
  // The count asked again (`common:buttons.retry`): after no answer, a server error or another operation
  // running; a change refused as a whole would be refused again.
  const canRecount = countFailed && !tooMany && countError?.response?.status !== 400;
  const result = shown && !countFailed ? shown.data ?? null : null;

  const choose = (key: string) => {
    setFieldKey(key);
    setFirst(null);
    setPicked(null);
    setError(null);
  };
  const chooseFirst = (next: string | null) => {
    setFirst(next);
    setPicked(null);
    setError(null);
  };
  const pick = (next: Picked) => {
    setPicked(next);
    setError(null);
  };

  const save = async () => {
    if (!body || !result || !field) return;
    // Read before the write: what the person picked, as the pickers show it.
    const what = field.first?.namesField ? shownText(firstBoxRef.current) || field.label : field.label;
    const value = picked?.value == null ? t('bulkEdit.emptied') : shownText(valueBoxRef.current);
    const applied = value ? t('bulkEdit.applied', { field: what, value }) : what;
    setSaving(true);
    setError(null);
    try {
      // Only the rows of the count: other rows than counted is refused (409), rows created since stay out.
      const res = await api.post<BulkEditWriteResult>(
        endpoint,
        { ...body, as_of: result.as_of, expected_rows: result.rows, fingerprint: result.fingerprint, ...(updateLinked ? { update_linked_values: true } : {}) },
        { timeout: BULK_EDIT_TIMEOUT_MS },
      );
      // The dialog says the outcome itself (no notice besides it); the list reloads behind it.
      setWritten({ result: res.data, applied });
      onDone(res.data);
    } catch (failure: any) {
      const status = failure?.response?.status;
      if (status === 409 && failure?.response?.data?.code === 'bulk_list_changed') {
        setError(t('bulkEdit.listChanged'));
        recount();
      } else if (status === 409) {
        // Another operation of the list runs (`operation_running`): in the words of the other operations.
        setError(getApiErrorMessage(failure, t, t('bulkEdit.failed')));
      } else if (failure?.response?.data?.code === 'bulk_too_many') {
        setError(t('bulkEdit.tooMany', { context: family }));
      } else if (status === 400) {
        setError(getApiErrorMessage(failure, t, t('bulkEdit.failed')));
      } else if (!failure?.response || proxyAnswered(failure)) {
        // No answer of the route (network, time out, an answer of the proxy): the change may have gone through.
        setError(t('bulkEdit.noAnswer', { context: family }));
      } else {
        setError(getApiErrorMessage(failure, t, t('bulkEdit.failed')));
      }
    } finally {
      setSaving(false);
    }
  };

  if (written) {
    return (
      <KanapDialog
        open={open}
        title={t('bulkEdit.title')}
        onClose={onClose}
        onSave={onClose}
        saveLabel={t('buttons.close')}
        saveVariant="action"
        showCancel={false}
      >
        <Stack spacing={0.25} ref={outcomeRef} data-testid="bulk-edit-done">
          <Stack direction="row" alignItems="center" spacing={1}>
            <CheckCircleOutlineIcon sx={{ fontSize: 16, color: 'kanap.teal', flexShrink: 0 }} />
            <Typography sx={{ ...statusSx, color: 'kanap.text.primary' }}>{t('bulkEdit.doneChanged', { count: written.result.changed, context: family })}</Typography>
          </Stack>
          <Typography sx={statusSx}>{written.applied}</Typography>
          {(written.result.to_check?.rows ?? 0) > 0 && (
            <Typography sx={statusSx} data-testid="bulk-edit-to-check">{t('bulkEdit.toCheck', { count: written.result.to_check!.rows })}</Typography>
          )}
          <OtherRows unchanged={written.result.unchanged} refused={written.result.refused ?? {}} />
        </Stack>
      </KanapDialog>
    );
  }

  return (
    <KanapDialog
      open={open}
      title={t('bulkEdit.title')}
      // Kept open while the change is written: its outcome is said here (Escape, the backdrop, the
      // close button and Cancel all come through onClose).
      onClose={() => { if (!saving) onClose(); }}
      onSave={save}
      saveLabel={result ? t('bulkEdit.save', { count: result.changes, context: family }) : t('bulkEdit.saveIdle')}
      saveDisabled={!result || result.changes === 0 || counting}
      saveLoading={saving}
    >
      <Stack spacing={1.5}>
        <PropertyRow label={t('bulkEdit.field')}>
          <TextField
            select
            variant="standard"
            value={fieldKey}
            onChange={(event) => choose(event.target.value)}
            SelectProps={{ MenuProps: reportFilterMenuProps, inputProps: { 'aria-label': t('bulkEdit.field') } }}
            sx={drawerSelectSx}
            disabled={saving}
          >
            {fields.map((option) => (
              <MenuItem key={option.key} value={option.key} sx={drawerMenuItemSx}>{option.label}</MenuItem>
            ))}
          </TextField>
        </PropertyRow>
        {field?.first && (
          <PropertyRow label={field.first.label}>
            <Box sx={hideInnerLabelSx} ref={firstBoxRef}>
              {field.first.render({ value: first, onChange: chooseFirst, label: field.first.label, disabled: saving })}
            </Box>
          </PropertyRow>
        )}
        {field && firstMade && (
          <PropertyRow label={t('bulkEdit.value')}>
            <Stack direction="row" alignItems="center" spacing={0.5}>
              {picked && picked.value == null ? (
                <Typography sx={{ ...statusSx, flex: 1, py: '5px' }} data-testid="bulk-edit-emptied">{t('bulkEdit.emptied')}</Typography>
              ) : (
                <Box sx={hideInnerLabelSx} key={`${field.key}:${first ?? ''}`} ref={valueBoxRef}>
                  {field.render({
                    value: picked?.value ?? null,
                    // Clearing the picker is "nothing picked"; emptying the field is the button beside it.
                    onChange: (next) => pick(next == null ? null : { value: next }),
                    label: field.label,
                    disabled: saving,
                    first,
                  })}
                </Box>
              )}
              {optional && (
                <Tooltip title={picked && picked.value == null ? t('bulkEdit.chooseValue') : t('bulkEdit.empty')}>
                  <IconButton
                    size="small"
                    aria-label={t('bulkEdit.empty')}
                    aria-pressed={!!picked && picked.value == null}
                    onClick={() => pick(picked && picked.value == null ? null : { value: null })}
                    disabled={saving}
                  >
                    <BackspaceOutlined sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
              )}
            </Stack>
          </PropertyRow>
        )}
        {body && (
          <Box role="status" aria-busy={counting}>
            {counting ? (
              <Stack direction="row" alignItems="center" spacing={1}>
                <CircularProgress size={12} />
                <Typography sx={statusSx}>{t('bulkEdit.counting', { context: family })}</Typography>
              </Stack>
            ) : tooMany ? (
              <Typography sx={statusSx}>{t('bulkEdit.tooMany', { context: family })}</Typography>
            ) : countFailed ? (
              <Stack direction="row" alignItems="center" spacing={1} sx={{ flexWrap: 'wrap' }}>
                <Typography sx={statusSx}>{refusedChange ?? t('bulkEdit.countFailed', { context: family })}</Typography>
                {canRecount && (
                  <Button size="small" variant="text" onClick={recount}>{t('buttons.retry')}</Button>
                )}
              </Stack>
            ) : result ? (
              <Stack spacing={0.25}>
                <Typography sx={statusSx}>{t('bulkEdit.willChange', { count: result.changes, context: family })}</Typography>
                {(result.to_check?.rows ?? 0) > 0 && (
                  <Typography sx={statusSx} data-testid="bulk-edit-will-check">{t('bulkEdit.willCheck', { count: result.to_check!.rows })}</Typography>
                )}
                {(result.linked_values?.run_build ?? 0) > 0 && (
                  <Typography sx={statusSx} data-testid="bulk-edit-linked-run-build">{t('bulkEdit.linkedRunBuild', { count: result.linked_values!.run_build })}</Typography>
                )}
                {(result.linked_values?.linked_values ?? 0) > 0 && (
                  <Typography sx={statusSx} data-testid="bulk-edit-linked-fields">{t('bulkEdit.linkedFields', { count: result.linked_values!.linked_values })}</Typography>
                )}
                {result.linked_values && (
                  <FormControlLabel
                    control={<Checkbox size="small" checked={updateLinked} onChange={(event) => setUpdateLinked(event.target.checked)} disabled={saving} />}
                    label={<Typography sx={statusSx}>{t('bulkEdit.updateLinked')}</Typography>}
                  />
                )}
                <OtherRows unchanged={result.unchanged} refused={result.refused ?? {}} />
              </Stack>
            ) : null}
          </Box>
        )}
        {saving && (
          <Stack direction="row" alignItems="center" spacing={1} role="status" aria-busy>
            <CircularProgress size={12} />
            <Typography sx={statusSx}>{t('bulkEdit.saving')}</Typography>
          </Stack>
        )}
        {error && <Typography role="alert" sx={statusSx}>{error}</Typography>}
      </Stack>
    </KanapDialog>
  );
}
