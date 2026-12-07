import React, { useEffect, useMemo, useState } from 'react';
import { Box, Button, Checkbox, CircularProgress, FormControlLabel, Stack, Typography } from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import type { Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { KanapDialog, PropertyRow } from '../../components/design';
import { BULK_EDIT_TIMEOUT_MS } from '../../components/bulk-edit/BulkEditDialog';
import type { AnalyticsLinkedField } from '../../services/analytics';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';

const ENDPOINT = '/budget-lines/align-linked-values';

/** One linked field of a line as the dry run lists it (`budget-line-linked-align.ts`). */
type AlignChange = {
  field_id: string;
  field: 'run_build' | 'dimension';
  target_axis_name: string | null;
  before: string | null;
  before_name: string | null;
  after: string;
  after_name: string | null;
};
type AlignLine = { id: string; ref: string; name: string; changes: AlignChange[] };
type AlignLeft = { id: string; ref: string; name: string; reason: string };
type AlignCount = {
  rows: number; changes: number; unchanged: number; refused: Record<string, number>; as_of: string; fingerprint: string;
  lines: AlignLine[]; left: AlignLeft[];
};
type AlignWrite = { rows: number; changed: number; unchanged: number; refused: Record<string, number> };

const statusSx = { fontSize: 13, color: 'kanap.text.secondary' } as const;
const quietSx = { fontSize: 12, color: 'kanap.text.tertiary' } as const;
const cellSx = { fontSize: 12, py: 0.5, px: 1, borderBottom: '1px solid', borderColor: 'kanap.border.default', textAlign: 'left', verticalAlign: 'top' } as const;
const refSx = { ...cellSx, fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums', color: 'kanap.text.secondary', whiteSpace: 'nowrap' } as const;
/**
 * The column headings stay in view while the body of the dialog scrolls (the one scrolling area of
 * `KanapDialog`): sticky at its top edge, 18 px above its content (the body's vertical padding).
 */
const headSx = {
  ...cellSx, fontSize: 11, fontWeight: 500, color: 'kanap.text.secondary',
  position: 'sticky', top: '-18px', zIndex: 1, bgcolor: 'kanap.bg.primary',
  // A collapsed border does not follow a sticky cell: the line under the headings is a shadow.
  boxShadow: (theme: Theme) => `inset 0 -1px 0 ${theme.palette.kanap.border.default}`,
} as const;

const refusedTotal = (refused: Record<string, number>) => Object.values(refused).reduce((sum, n) => sum + n, 0);

/**
 * "Align on linked values" of the budget lines list (lot B5 of 26.12.2): one box per linked field of
 * the workspace, all ticked at opening. Each set of ticked fields is counted by a dry run (the boxes
 * wait for it: one count at a time), which lists line by line what changes and names the lines left
 * with their reason; the write sends back the count's `as_of`, `expected_rows` and `fingerprint`.
 * Once written, the dialog stays on the outcome with Close alone, and `onDone` reloads the list.
 */
export default function LinkedAlignDialog({ open, onClose, selection, linkedFields, onDone }: {
  open: boolean;
  onClose: () => void;
  /** The body part of `useBulkSelection`: the lines chosen, or every line of the filter. */
  selection: Record<string, unknown>;
  linkedFields: AnalyticsLinkedField[];
  onDone: () => void;
}) {
  const { t } = useTranslation(['common', 'ops']);
  const [ticked, setTicked] = useState<string[]>([]);
  const [counted, setCounted] = useState<{ key: string; data?: AlignCount; error?: any } | null>(null);
  const [turn, setTurn] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [written, setWritten] = useState<AlignWrite | null>(null);
  // Each opening starts afresh, every field ticked (reset while rendering the opening, before the count).
  const [openedAt, setOpenedAt] = useState(false);
  if (open !== openedAt) {
    setOpenedAt(open);
    if (open) {
      setTicked(linkedFields.map((field) => field.id));
      setCounted(null);
      setError(null);
      setWritten(null);
    }
  }

  const body = useMemo(() => (ticked.length > 0 ? { ...selection, fields: ticked } : null), [selection, ticked]);
  const key = body ? `${JSON.stringify(body)}#${turn}` : null;
  useEffect(() => {
    if (!open || written || !body || !key) return undefined;
    let live = true;
    api.post<AlignCount>(ENDPOINT, { ...body, dry_run: true }, { timeout: BULK_EDIT_TIMEOUT_MS }).then(
      (res) => { if (live) setCounted({ key, data: res.data }); },
      (failure: unknown) => { if (live) setCounted({ key, error: failure }); },
    );
    return () => { live = false; };
    // The body by its key: a new object of the same content counts nothing again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, written, key]);
  const shown = counted && counted.key === key ? counted : null;
  const counting = body != null && !shown;
  const countError = shown?.error;
  const tooMany = countError?.response?.data?.code === 'bulk_too_many';
  const result = shown?.data ?? null;

  const fieldLabel = (field: { field: string; target_axis_name: string | null }) =>
    (field.field === 'run_build' ? t('ops:opex.fields.runBuild') : field.target_axis_name ?? '');
  const valueLabel = (change: AlignChange, side: 'before' | 'after') => {
    const value = change[side];
    if (value == null) return t('bulkEdit.emptied');
    if (change.field === 'run_build') return t(`ops:opex.runBuild.${value}`);
    return change[side === 'before' ? 'before_name' : 'after_name'] ?? '';
  };
  const toggle = (id: string, on: boolean) => setTicked((prev) => (on ? linkedFields.map((f) => f.id).filter((f) => f === id || prev.includes(f)) : prev.filter((f) => f !== id)));

  const save = async () => {
    if (!body || !result) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.post<AlignWrite>(
        ENDPOINT,
        { ...body, as_of: result.as_of, expected_rows: result.rows, fingerprint: result.fingerprint },
        { timeout: BULK_EDIT_TIMEOUT_MS },
      );
      setWritten(res.data);
      onDone();
    } catch (failure: any) {
      const status = failure?.response?.status;
      if (status === 409 && failure?.response?.data?.code === 'bulk_list_changed') {
        setError(t('bulkEdit.listChanged'));
        setTurn((n) => n + 1);
      } else if (!failure?.response || [502, 504, 524].includes(status)) {
        setError(t('bulkEdit.noAnswer'));
      } else {
        setError(getApiErrorMessage(failure, t, t('bulkEdit.failed')));
      }
    } finally {
      setSaving(false);
    }
  };

  const refusedRows = (refused: Record<string, number>) => refusedTotal(refused) > 0 && (
    <>
      <Typography sx={statusSx}>{t('linkedAlign.left', { count: refusedTotal(refused) })}</Typography>
      <Box component="ul" sx={{ m: 0, pl: 2 }}>
        {Object.entries(refused).filter(([, n]) => n > 0).map(([code, n]) => (
          <Typography component="li" key={code} sx={quietSx} data-refusal={code}>
            {t('bulkEdit.refusal', { reason: t(`bulkEdit.refusals.${code}`, { defaultValue: t('bulkEdit.refusals.other') }), count: n })}
          </Typography>
        ))}
      </Box>
    </>
  );

  if (written) {
    return (
      <KanapDialog open={open} title={t('linkedAlign.title')} onClose={onClose} onSave={onClose} saveLabel={t('buttons.close')} saveVariant="action" showCancel={false}>
        <Stack spacing={0.25} data-testid="linked-align-done">
          <Stack direction="row" alignItems="center" spacing={1}>
            <CheckCircleOutlineIcon sx={{ fontSize: 16, color: 'kanap.teal', flexShrink: 0 }} />
            <Typography sx={{ ...statusSx, color: 'kanap.text.primary' }}>{t('linkedAlign.done', { count: written.changed })}</Typography>
          </Stack>
          {written.unchanged > 0 && <Typography sx={quietSx}>{t('linkedAlign.unchanged', { count: written.unchanged })}</Typography>}
          {refusedRows(written.refused ?? {})}
        </Stack>
      </KanapDialog>
    );
  }

  return (
    <KanapDialog
      open={open}
      title={t('linkedAlign.title')}
      onClose={() => { if (!saving) onClose(); }}
      onSave={save}
      saveLabel={result ? t('linkedAlign.save', { count: result.changes }) : t('linkedAlign.saveIdle')}
      saveDisabled={!result || result.changes === 0 || counting}
      saveLoading={saving}
    >
      <Stack spacing={1.5}>
        <PropertyRow label={t('linkedAlign.fields')}>
          <Stack>
            {linkedFields.map((field) => (
              <FormControlLabel
                key={field.id}
                control={<Checkbox size="small" checked={ticked.includes(field.id)} onChange={(event) => toggle(field.id, event.target.checked)} disabled={saving || counting} />}
                label={<Typography sx={statusSx}>{fieldLabel(field)}</Typography>}
              />
            ))}
          </Stack>
        </PropertyRow>
        {body && (
          <Box role="status" aria-busy={counting}>
            {counting ? (
              <Stack direction="row" alignItems="center" spacing={1}>
                <CircularProgress size={12} />
                <Typography sx={statusSx}>{t('linkedAlign.counting')}</Typography>
              </Stack>
            ) : tooMany ? (
              <Typography sx={statusSx}>{t('bulkEdit.tooMany')}</Typography>
            ) : countError ? (
              <Stack direction="row" alignItems="center" spacing={1} sx={{ flexWrap: 'wrap' }}>
                <Typography sx={statusSx}>{getApiErrorMessage(countError, t, t('bulkEdit.countFailed'))}</Typography>
                {countError?.response?.status !== 400 && <Button size="small" variant="text" onClick={() => setTurn((n) => n + 1)}>{t('buttons.retry')}</Button>}
              </Stack>
            ) : result ? (
              <Stack spacing={0.75}>
                <Stack spacing={0.25}>
                  <Typography sx={statusSx}>{t('linkedAlign.willChange', { count: result.changes })}</Typography>
                  {result.unchanged > 0 && <Typography sx={quietSx}>{t('linkedAlign.unchanged', { count: result.unchanged })}</Typography>}
                  {refusedRows(result.refused ?? {})}
                </Stack>
                {(result.lines.length > 0 || result.left.length > 0) && (
                  // No height of its own: the body of the dialog is the one area that scrolls.
                  <Box sx={{ border: '1px solid', borderColor: 'kanap.border.default', borderRadius: '6px' }} data-testid="linked-align-lines">
                    <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr>
                          {['line', 'field', 'before', 'after'].map((column) => (
                            <Box component="th" key={column} colSpan={column === 'line' ? 2 : 1} sx={headSx}>
                              {t(`linkedAlign.${column}`)}
                            </Box>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {result.lines.flatMap((line) => line.changes.map((change, index) => (
                          <tr key={`${line.id}:${change.field_id}`} data-line={line.ref}>
                            <Box component="td" sx={refSx}>{index === 0 ? line.ref : ''}</Box>
                            <Box component="td" sx={{ ...cellSx, color: 'kanap.text.primary' }}>{index === 0 ? line.name : ''}</Box>
                            <Box component="td" sx={cellSx}>{fieldLabel(change)}</Box>
                            <Box component="td" sx={{ ...cellSx, color: 'kanap.text.tertiary' }}>{valueLabel(change, 'before')}</Box>
                            <Box component="td" sx={{ ...cellSx, color: 'kanap.text.primary' }}>{valueLabel(change, 'after')}</Box>
                          </tr>
                        )))}
                        {result.left.map((line) => (
                          <tr key={line.id} data-left={line.ref}>
                            <Box component="td" sx={refSx}>{line.ref}</Box>
                            <Box component="td" sx={{ ...cellSx, color: 'kanap.text.primary' }}>{line.name}</Box>
                            <Box component="td" colSpan={3} sx={{ ...cellSx, color: 'kanap.text.tertiary' }}>
                              {t(`bulkEdit.refusals.${line.reason}`, { defaultValue: t('bulkEdit.refusals.other') })}
                            </Box>
                          </tr>
                        ))}
                      </tbody>
                    </Box>
                  </Box>
                )}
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
