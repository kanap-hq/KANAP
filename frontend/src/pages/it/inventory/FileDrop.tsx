import React from 'react';
import { Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { rowErrorText, refusedFileHeading, type ImportReport } from '../../../components/csv/CsvImportDialog';
import { csvEntityOf } from '../../../components/csv/csvLabels';
import { csvRequestErrorMessage } from '../../../components/csv/csvRequestError';
import ImportHeaderHelp, { refusedForHeader } from '../../../components/csv/ImportHeaderHelp';
import { useImportFiles } from '../../../components/csv/importFiles';
import { screenLanguage } from '../../../components/csv/readings';
import InfoHint from '../../../components/workspace/InfoHint';
import { tealLinkSx } from '../../../theme/formSx';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { downloadBlob, extractFilenameFromDisposition } from '../../../utils/downloadBlob';
import { K } from './inventoryText';

/** What the server takes (`ATTACHMENT_MAX_BYTES`). */
const FILE_MAX_MB = 20;
const ERRORS_SHOWN = 5;
const ENDPOINT = '/inventory/file';
const ENTITY = csvEntityOf(ENDPOINT);

/** Where a file is given: it is read at once, and refused as a whole with the reason. No record changes here. */
export default function FileDrop({ onLoaded, onCancel }: {
  /** `notes`: what the reading left out of the file. */
  onLoaded: (notes: string[]) => void;
  /** Back to the lists. Absent when nothing was ever read. */
  onCancel?: () => void;
}) {
  const { t, i18n } = useTranslation(['common', 'it', 'ops', 'errors']);
  const language = screenLanguage(i18n.resolvedLanguage || i18n.language);
  const { accept, workbook } = useImportFiles();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [over, setOver] = React.useState(false);
  const [file, setFile] = React.useState<File | null>(null);
  const [reading, setReading] = React.useState(false);
  const [complete, setComplete] = React.useState(false);
  const [report, setReport] = React.useState<ImportReport | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);
  const words = (key: string, values?: Record<string, unknown>) => t(`it:${K}${key}`, values);
  const said = (messages: NonNullable<ImportReport['warnings']>) => [
    ...messages.slice(0, ERRORS_SHOWN).map((message) => rowErrorText(message, t, ENTITY)),
    ...(messages.length > ERRORS_SHOWN ? [t('csv.andMoreErrors', { count: messages.length - ERRORS_SHOWN })] : []),
  ];

  const read = async (next: File | null | undefined) => {
    if (!next || reading) return;
    setFile(next);
    setReport(null);
    setFailure(null);
    const tooLarge = words('file.tooLarge', { max: FILE_MAX_MB });
    if (next.size > FILE_MAX_MB * 1024 * 1024) { setFailure(tooLarge); return; }
    setReading(true);
    try {
      const form = new FormData();
      form.append('file', next);
      const { data } = await api.post<ImportReport>(`${ENDPOINT}/import`, form, { params: { complete, language, dryRun: false } });
      if (!data.ok) { setReport(data); return; }
      onLoaded([
        data.notices?.firstSheetOnly !== undefined && t('ops:operations.budgetFile.firstSheetOnly', { name: data.notices.firstSheetOnly }),
        (data.ignoredColumns ?? []).length > 0 && t('csv.ignoredColumns', { columns: data.ignoredColumns!.join(', ') }),
        ...said(data.warnings ?? []),
      ].filter((note): note is string => !!note));
    } catch (error) {
      const size = (error as { response?: { status?: number } }).response?.status === 413;
      setFailure(size ? tooLarge : getApiErrorMessage(error, t, t('csv.fileNotFormatted')));
    } finally {
      setReading(false);
    }
  };
  const downloadTemplate = async () => {
    setFailure(null);
    try {
      const answer = await api.get<Blob>(`${ENDPOINT}/export`, { params: { language, scope: 'template' }, responseType: 'blob' });
      const headers = (answer.headers ?? {}) as Record<string, string | undefined>;
      downloadBlob(new Blob([answer.data], { type: 'text/csv;charset=utf-8' }), extractFilenameFromDisposition(headers['content-disposition']) || 'template.csv');
    } catch (error) {
      setFailure(await csvRequestErrorMessage(error, t, t('messages.exportFailed')));
    }
  };

  return (
    <Box sx={{ mt: 2 }}>
      {failure && <Alert severity="error" sx={{ mb: 1.5 }}>{failure}</Alert>}
      {report && (
        <Alert severity="error" sx={{ mb: 1.5 }}>
          <Box sx={{ fontWeight: 500 }}>{[file?.name, t(refusedFileHeading(report.errors))].filter(Boolean).join(': ')}</Box>
          {said(report.errors).map((line, index) => <div key={index}>{line}</div>)}
          {refusedForHeader(report.errors) && (
            <ImportHeaderHelp entity={ENTITY} file={file} request={words('title')} onDownloadTemplate={() => { void downloadTemplate(); }} onLeave={() => undefined} />
          )}
        </Alert>
      )}
      <Box
        data-testid="inventory-file-drop"
        onDragOver={(event) => { event.preventDefault(); if (!reading) setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => { event.preventDefault(); setOver(false); void read(event.dataTransfer.files?.[0]); }}
        sx={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 260, px: 2.5, py: 5, textAlign: 'center',
          border: '1.5px dashed', borderColor: over ? 'primary.main' : 'kanap.border.field', borderRadius: '10px', bgcolor: over ? 'kanap.bg.hover' : 'kanap.bg.primary',
        }}
      >
        {reading ? (
          <Box role="status" sx={{ display: 'flex', alignItems: 'center', gap: 1.25, fontSize: 13, color: 'kanap.text.secondary' }}>
            <CircularProgress size={16} aria-hidden />
            {words('file.reading', { name: file?.name ?? '' })}
          </Box>
        ) : (
          <>
            <Typography component="h2" sx={{ fontSize: 16, fontWeight: 500 }}>{words('file.drop')}</Typography>
            <Typography sx={{ mt: 0.75, mb: 2, maxWidth: 520, fontSize: 13, color: 'kanap.text.secondary' }}>{words(workbook ? 'file.hintWorkbook' : 'file.hint')}</Typography>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Button variant="action-primary" onClick={() => inputRef.current?.click()}>{words('file.pick')}</Button>
              {onCancel && <Button variant="action" onClick={onCancel}>{words('file.back')}</Button>}
            </Box>
            <Box sx={{ mt: 1.5, display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <FormControlLabel
                control={<Checkbox size="small" checked={complete} onChange={(event) => setComplete(event.target.checked)} />}
                label={words('file.complete')}
                slotProps={{ typography: { sx: { fontSize: 13 } } }}
                sx={{ mr: 0 }}
              />
              <InfoHint text={words('file.completeHint')} />
            </Box>
            <Box component="button" type="button" onClick={() => { void downloadTemplate(); }} sx={{ ...tealLinkSx, mt: 1.5, fontSize: 13 }}>{t('csv.downloadTemplate')}</Box>
          </>
        )}
        <input
          type="file"
          ref={inputRef}
          hidden
          accept={accept}
          aria-label={words('file.pick')}
          // The same file, corrected, can be given again.
          onChange={(event) => { const next = event.target.files?.[0]; event.target.value = ''; void read(next); }}
        />
      </Box>
    </Box>
  );
}
