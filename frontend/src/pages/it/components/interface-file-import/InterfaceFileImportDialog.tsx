import React, { useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import api from '../../../../api';
import { downloadBlob, extractFilenameFromDisposition } from '../../../../utils/downloadBlob';
import KanapDialog from '../../../../components/design/KanapDialog';
import ImportExampleButton from '../../../../components/csv/ImportExampleButton';
import { CsvValidationResults } from '../../../../components/csv/CsvValidationResults';
import { csvRequestErrorMessage } from '../../../../components/csv/csvRequestError';
import { useImportFiles } from '../../../../components/csv/importFiles';
import { screenLanguage } from '../../../../components/csv/readings';
import { INTERFACE_FILE_MAX_MB, importInterfaceFile, readInterfaceFileRefusal, type InterfaceFileReport } from '../../../../api/endpoints/interfaceFiles';
import { INTERFACE_LINKS_KEY } from '../interface-instances/UsageLinks';
import { gapSentence, readableReport } from './interfaceFileTexts';

type InterfaceFileImportDialogProps = { open: boolean; onClose: () => void; onImported: () => void };

const BASE = 'components.interfaceFileImport';
/** What a load changes and the interface pages read: the list reloads by itself. */
const LOADED_KEYS = [INTERFACE_LINKS_KEY, ['interface-instances'], ['interface-map'], ['interface-map-focus']];

/**
 * The import of the interface file: the file is checked as soon as it is chosen, the report says what the
 * load would do, its refused rows and the gaps to confirm; the load sends the fingerprint of the check shown,
 * and the load button is the confirmation of its gaps. A state that changed since the check brings the new
 * check (the server's, else checked again once). Escape and Cancel close during a check (nothing is
 * written), never during a load.
 */
export default function InterfaceFileImportDialog({ open, onClose, onImported }: InterfaceFileImportDialogProps) {
  const { t, i18n } = useTranslation(['it', 'errors', 'common']);
  const language = screenLanguage(i18n.resolvedLanguage || i18n.language);
  const { accept, workbook } = useImportFiles();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  // The call whose answer the dialog takes: a new file or a close drops the answers of the others.
  const call = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<InterfaceFileReport | null>(null);
  const [busy, setBusy] = useState<'checking' | 'loading' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const [hover, setHover] = useState(false);
  const loadingRef = useRef(false);

  const heavy = () => t('errors:INTERFACE_FILE_TOO_HEAVY', { max_mb: INTERFACE_FILE_MAX_MB });
  /**
   * A refused request in the screen's words. A load without an answer (the network, a 5xx) may have been written:
   * its sentence says so. A refusal without a code of the server (a proxy's 413 or 502 page) gets the dialog's
   * sentence, never the English of the server or of axios.
   */
  const refusalText = async (failure: unknown, loading: boolean) => {
    const fallback = t(`${BASE}.failed`);
    const response = (failure as { response?: { status?: number; data?: unknown } } | null)?.response;
    const data = response?.data as { code?: unknown; message?: unknown } | undefined;
    const coded = !!data && typeof data === 'object' && typeof data.code === 'string' && data.code !== '';
    const status = response?.status ?? 0;
    if (loading && (!response || status >= 500)) return t(`${BASE}.unknown`);
    if (status === 413 && !coded) return heavy();
    if (!coded && (!response || status >= 500 || (status !== 403 && status !== 429))) return fallback;
    const text = await csvRequestErrorMessage(failure, t, fallback);
    return text === data?.message || text === (failure as Error).message ? fallback : text;
  };

  const check = async (chosen: File, again = false) => {
    const id = ++call.current;
    setBusy('checking');
    setError(null);
    setReport(null);
    try {
      const answer = await importInterfaceFile(chosen, { dryRun: true, language });
      if (id === call.current) setReport(answer);
    } catch (failure) {
      if (id !== call.current) return;
      const refusal = readInterfaceFileRefusal(failure);
      // The interfaces changed while the file was checked: checked again, once.
      if (refusal.changed && !again) {
        void check(chosen, true);
        return;
      }
      if (refusal.report) setReport(refusal.report);
      else {
        const text = await refusalText(failure, false);
        if (id === call.current) setError(text);
      }
    } finally {
      if (id === call.current) setBusy(null);
    }
  };

  const load = async () => {
    // A second click before the button turns off sends nothing.
    if (!file || !report?.fingerprint || loadingRef.current) return;
    loadingRef.current = true;
    const id = ++call.current;
    setBusy('loading');
    setError(null);
    setChanged(false);
    try {
      setReport(await importInterfaceFile(file, { dryRun: false, fingerprint: report.fingerprint, language }));
      for (const queryKey of LOADED_KEYS) void queryClient.invalidateQueries({ queryKey });
      onImported();
    } catch (failure) {
      const refusal = readInterfaceFileRefusal(failure);
      if (refusal.changed) {
        // The state moved since the check: its new check replaces the one shown, and the load is to ask again.
        setChanged(true);
        if (refusal.preview) setReport(refusal.preview);
        else {
          void check(file, true);
          return;
        }
      } else if (refusal.report) setReport(refusal.report);
      else {
        const text = await refusalText(failure, true);
        if (id === call.current) setError(text);
      }
    } finally {
      loadingRef.current = false;
      if (id === call.current) setBusy(null);
    }
  };

  const choose = (next: File | null | undefined) => {
    if (!next || busy === 'loading') return;
    setFile(next);
    setChanged(false);
    if (next.size <= INTERFACE_FILE_MAX_MB * 1024 * 1024) {
      void check(next);
      return;
    }
    // Heavier than the server reads: refused here, nothing sent.
    call.current += 1;
    setBusy(null);
    setReport(null);
    setError(heavy());
  };

  const template = async () => {
    setError(null);
    try {
      const res = await api.get('/interface-files/export', { params: { scope: 'template', language }, responseType: 'blob' });
      const disposition = (res.headers?.['content-disposition'] ?? res.headers?.['Content-Disposition']) as string | undefined;
      downloadBlob(res.data as Blob, extractFilenameFromDisposition(disposition) ?? 'interfaces_template.csv');
    } catch (failure) {
      setError(await csvRequestErrorMessage(failure, t, t('common:messages.exportFailed')));
    }
  };

  const reset = () => {
    call.current += 1;
    setFile(null);
    setReport(null);
    setBusy(null);
    setError(null);
    setChanged(false);
  };

  const close = () => {
    if (busy === 'loading') return;
    reset();
    onClose();
  };

  const pickFile = () => {
    if (busy !== 'loading') inputRef.current?.click();
  };

  const done = !!report && !report.dryRun && report.ok;
  // What the person confirms, in the order of the file: what a row goes beyond or deletes, and the other interfaces a job changes for.
  const gaps = report?.dryRun ? [
    ...(report.gaps ?? []).map((gap) => ({ row: gap.row, text: gapSentence(gap, t) })),
    ...(report.shared_jobs ?? []).map(({ row, job, interfaces }) => ({ row, text: t(`${BASE}.sharedJob`, { job, interfaces: interfaces.join(', ') }) })),
  ].sort((a, b) => a.row - b.row) : [];
  // A load's report says what was written: the check's warnings (an instance "will be created") are not its words.
  const shown = report ? readableReport(report.dryRun ? report : { ...report, warnings: [] }, t) : null;
  const sheet = report?.notices?.firstSheetOnly;

  return (
    <KanapDialog
      open={open}
      title={t(`${BASE}.title`)}
      onClose={close}
      onExited={reset}
      disableEscapeKeyDown={busy === 'loading'}
      closeDisabled={busy === 'loading'}
      onSave={load}
      saveLabel={t(gaps.length > 0 ? `${BASE}.loadConfirm` : `${BASE}.load`)}
      saveDisabled={!report?.dryRun || !report.ok || !report.fingerprint || busy !== null}
      saveLoading={busy === 'loading'}
      showSave={!done}
      cancelLabel={done ? t('common:buttons.close') : undefined}
      sx={{ maxWidth: 600 }}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {!done && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
            <Button variant="text" size="small" startIcon={<DownloadIcon />} onClick={template}>{t('common:csv.downloadTemplate')}</Button>
            <ImportExampleButton example="interfaces" onError={setError} />
          </Box>
        )}
        {!done && (
          <Box
            role="button"
            tabIndex={0}
            aria-disabled={busy === 'loading' || undefined}
            onClick={pickFile}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              // The dialog's form takes Enter: the key opens the file picker only.
              event.preventDefault();
              event.stopPropagation();
              pickFile();
            }}
            onDragOver={(event) => { event.preventDefault(); setHover(true); }}
            onDragLeave={() => setHover(false)}
            onDrop={(event) => { event.preventDefault(); setHover(false); choose(event.dataTransfer.files?.[0]); }}
            sx={{
              border: '2px dashed', borderColor: hover ? 'primary.main' : 'divider', borderRadius: 1, p: 3, textAlign: 'center',
              cursor: busy === 'loading' ? 'default' : 'pointer', transition: 'border-color 0.2s',
              '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
            }}
          >
            <Typography sx={{ overflowWrap: 'anywhere' }}>{file ? file.name : t(workbook ? 'common:csv.dragDropFileOrClick' : 'common:csv.dragDropOrClick')}</Typography>
            <input
              type="file"
              ref={inputRef}
              hidden
              accept={accept}
              onChange={(event) => { choose(event.target.files?.[0]); event.target.value = ''; }}
            />
          </Box>
        )}
        {busy === 'checking' && (
          <Box role="status" aria-busy sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <CircularProgress size={12} />
            <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${BASE}.checking`)}</Typography>
          </Box>
        )}
        {changed && <Typography role="status" sx={{ fontSize: 13 }}>{t(`${BASE}.changed`)}</Typography>}
        {error && <Alert severity="error">{error}</Alert>}
        {shown && <CsvValidationResults result={{ ...shown, skipped: 0 }} entity="interface-files" />}
        {sheet && <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('errors:XLSX_FIRST_SHEET_ONLY', { name: sheet })}</Typography>}
        {gaps.length > 0 && (
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>{t(`${BASE}.gaps`)}</Typography>
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {gaps.map((gap, index) => (
                <Typography component="li" variant="body2" key={`${gap.row}-${index}`}>
                  <Box component="span" sx={{ fontWeight: 500 }}>{t('common:csv.rowPrefix', { row: gap.row })}</Box>{' '}
                  {gap.text}
                </Typography>
              ))}
            </Box>
          </Box>
        )}
      </Box>
    </KanapDialog>
  );
}
