import React, { useRef, useState } from 'react';
import { Alert, Box, CircularProgress, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import KanapDialog from '../../../../components/design/KanapDialog';
import { CsvValidationResults } from '../../../../components/csv/CsvValidationResults';
import { csvRequestErrorMessage } from '../../../../components/csv/csvRequestError';
import { useImportFiles } from '../../../../components/csv/importFiles';
import { screenLanguage } from '../../../../components/csv/readings';
import { importInterfaceFile, readInterfaceFileRefusal, type InterfaceFileReport } from '../../../../api/endpoints/interfaceFiles';
import { gapSentence, readableReport } from './interfaceFileTexts';

type InterfaceFileImportDialogProps = { open: boolean; onClose: () => void; onImported: () => void };

const BASE = 'components.interfaceFileImport';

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
  const inputRef = useRef<HTMLInputElement>(null);
  // The call whose answer the dialog takes: a new file or a close drops the answers of the others.
  const call = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<InterfaceFileReport | null>(null);
  const [busy, setBusy] = useState<'checking' | 'loading' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const [hover, setHover] = useState(false);

  /** A refused request in the screen's words; one without a sentence of its own gets the dialog's, never the server's English. */
  const refusalText = async (failure: unknown) => {
    const fallback = t(`${BASE}.failed`);
    const text = await csvRequestErrorMessage(failure, t, fallback);
    const english = (failure as { response?: { data?: { message?: unknown } } } | null)?.response?.data?.message;
    return text === english ? fallback : text;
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
      else setError(await refusalText(failure));
    } finally {
      if (id === call.current) setBusy(null);
    }
  };

  const load = async () => {
    if (!file || !report?.fingerprint) return;
    const id = ++call.current;
    setBusy('loading');
    setError(null);
    setChanged(false);
    try {
      setReport(await importInterfaceFile(file, { dryRun: false, fingerprint: report.fingerprint, language }));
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
      else setError(await refusalText(failure));
    } finally {
      if (id === call.current) setBusy(null);
    }
  };

  const choose = (next: File | null | undefined) => {
    if (!next || busy === 'loading') return;
    setFile(next);
    setChanged(false);
    void check(next);
  };

  const close = () => {
    if (busy === 'loading') return;
    call.current += 1;
    onClose();
  };

  const reset = () => {
    setFile(null);
    setReport(null);
    setBusy(null);
    setError(null);
    setChanged(false);
  };

  const done = !!report && !report.dryRun && report.ok;
  const gaps = report?.dryRun ? report.gaps ?? [] : [];
  const shown = report ? readableReport(report, t) : null;
  const sheet = report?.notices?.firstSheetOnly;

  return (
    <KanapDialog
      open={open}
      title={t(`${BASE}.title`)}
      onClose={close}
      onExited={reset}
      disableEscapeKeyDown={busy === 'loading'}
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
          <Box
            onClick={() => inputRef.current?.click()}
            onDragOver={(event) => { event.preventDefault(); setHover(true); }}
            onDragLeave={() => setHover(false)}
            onDrop={(event) => { event.preventDefault(); setHover(false); choose(event.dataTransfer.files?.[0]); }}
            sx={{
              border: '2px dashed', borderColor: hover ? 'primary.main' : 'divider', borderRadius: 1, p: 3, textAlign: 'center',
              cursor: busy === 'loading' ? 'default' : 'pointer', transition: 'border-color 0.2s',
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
                  {gapSentence(gap, t)}
                </Typography>
              ))}
            </Box>
          </Box>
        )}
      </Box>
    </KanapDialog>
  );
}
