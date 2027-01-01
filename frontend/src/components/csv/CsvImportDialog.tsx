import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Button, Box, Typography, Alert, LinearProgress, Divider } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import api from '../../api';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { csvRequestErrorMessage } from './csvRequestError';
import { csvEntityOf, csvFieldLabel } from './csvLabels';
import { CsvReportMessage, csvMessageText } from './csvMessage';
import { withCatalogValueName } from '../../utils/catalogReportMessage';
import { AmountReading, DateReading, amountReadingOf, dateReadingOf, screenLanguage } from './readings';
import { useImportFiles } from './importFiles';
import ImportExampleButton, { type ImportExampleKey } from './ImportExampleButton';
import ImportHeaderHelp, { refusedForHeader } from './ImportHeaderHelp';
import ImportMatchesView, { type UndoneMatch } from './ImportMatchesView';
import { importFollowsClearingRule } from './clearingRule';
import InfoHint from '../workspace/InfoHint';
import KanapDialog from '../design/KanapDialog';
import type { CsvImportResult } from './csv.types';

export type ImportReport = {
  ok: boolean;
  dryRun: boolean;
  total: number;
  inserted: number;
  updated: number;
  processed?: number;
  /** Rows identical to what is stored, left untouched (budget rows import only). */
  unchanged?: number;
  /** Stored values the rows clear with `-` (D21 of 26.11.9), counted alike at the check and at the load. */
  cleared?: number;
  errors: RowError[];
  /** Rows that import, with a note on how (account numbers whose leading zeros are dropped). */
  warnings?: RowError[];
  /** How the server read the dates and the amounts, in English, when it had to choose. */
  notices?: { dates: string | null; amounts: string | null; firstSheetOnly?: string };
  /** Headers the importer does not know and left out of the import. */
  ignoredColumns?: string[];
} & Pick<CsvImportResult, 'matches' | 'matchesTotal' | 'refusedProposals' | 'refusedProposalsTotal'>;

/**
 * `code`: the error code the interface translates, when the server gave one (MARKDOWN_TOO_LARGE, ...),
 * with the values its sentence names (`params`). Row 0 is the header.
 */
type RowError = CsvReportMessage;

/** A row error in the interface language when it has a code, with the column it is about. */
export function rowErrorText(err: RowError, t: TFunction, entity: string): string {
  // The report names a column by its key: the screen names it by its label, as the card of Kad.
  const label = (key: string) => csvFieldLabel(t, entity, { csvColumn: key, label: key });
  const message = csvMessageText(withCatalogValueName(err, t), t, label);
  if (err.row === 0) return t('csv.headerError', { message });
  // A dimension column has no entry of its own: the server names it by its dimension's name.
  const column = err.column ? err.columnName?.trim() || label(err.column) : err.column;
  return err.code && column
    ? t('csv.rowColumnError', { row: err.row, column, message })
    : t('csv.rowError', { row: err.row, message });
}

/** The notice sentences and the switch labels, shared with the budget file import. */
// `t` is bound to `common` (the first namespace): the `ops` keys need their prefix.
const K = 'ops:operations.budgetFile.';

/**
 * The heading of a refused file. Every importer numbers the data rows from 2 (row 1 is the header):
 * an error on row 0 or 1 is about the file itself (a header mismatch, an empty file, an unknown
 * column), the others are about the rows.
 */
export function refusedFileHeading(errors: ImportReport['errors']): 'csv.fileNotFormatted' | 'csv.validationFailed' {
  return errors.length > 0 && errors.every((e) => e.row >= 2) ? 'csv.validationFailed' : 'csv.fileNotFormatted';
}

/** Created, updated and unchanged rows after a load. A count of zero is left out. */
function loadedSummary(report: ImportReport, t: TFunction): string {
  const parts: string[] = [];
  if (report.inserted > 0) parts.push(t('csv.loadedCreated', { count: report.inserted }));
  if (report.updated > 0) parts.push(t('csv.loadedUpdated', { count: report.updated }));
  if ((report.unchanged ?? 0) > 0) parts.push(t('csv.loadedUnchanged', { count: report.unchanged }));
  if (parts.length === 0) return t('csv.loadedSuccessfully', { count: report.processed ?? report.total ?? 0 });
  return parts.join(', ');
}

export default function CsvImportDialog({
  open,
  onClose,
  endpoint,
  title: titleProp,
  onImported,
  params,
  preflight = true,
  flexibleFormat = false,
  hint,
  hintList,
  example,
  options,
  maxSize,
  summary,
}: {
  // i18n handled below
  open: boolean;
  onClose: () => void;
  endpoint: string; // e.g. '/suppliers'
  title?: string;
  onImported?: () => void; // called after successful non-dryRun import
  params?: Record<string, string | number | boolean | null | undefined>;
  preflight?: boolean; // when false, skip preflight and perform single-step upload
  /**
   * The master-data files: the separator, the amount convention and the dates
   * follow the screen language, and an Excel-saved file imports as it is. The
   * files that keep the semicolon (CoA templates, the IT and portfolio
   * registers) leave this off.
   */
  flexibleFormat?: boolean;
  /** The values the file's columns accept, when the template's titles do not say it: a tooltip beside the template. */
  hint?: string;
  /** Rules to read before filling the file, as a short list under the description: one introduction, then one line per rule. */
  hintList?: { intro: string; items: string[] };
  /** The import's example file, offered next to the template. */
  example?: ImportExampleKey;
  /** The import's own choices, above the file; each one goes in `params`. */
  options?: React.ReactNode;
  /** The largest file the import takes, and what is said of a larger one: before it is sent, and when a server on the way refuses it. */
  maxSize?: { bytes: number; message: string };
  /** What a file that imports gives, at the check and after the load, when its rows are not records created or updated. */
  summary?: (report: ImportReport) => string;
}) {
  const { t, i18n } = useTranslation(['common', 'ops']);
  const language = screenLanguage(i18n.resolvedLanguage || i18n.language);
  const entity = csvEntityOf(endpoint);
  const { accept, workbook } = useImportFiles();
  const [file, setFile] = useState<File | null>(null);
  const [hover, setHover] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  // The reading a switch or an earlier report settled on, pinned for the import that follows.
  const [dateOrder, setDateOrder] = useState<DateReading | null>(null);
  const [amountReading, setAmountReading] = useState<AmountReading | null>(null);
  // The request itself failed: the server's message, shown instead of a report.
  const [requestError, setRequestError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // The matches the person undid on the check (lot I3 of 26.11.9): the next check and the load send them.
  const [unmatched, setUnmatched] = useState<UndoneMatch[]>([]);
  // The matches stay unfolded while the file is checked again after an undo.
  const [matchesOpen, setMatchesOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const dateNotice = report?.notices?.dates ?? null;
  const amountNotice = report?.notices?.amounts ?? null;
  // An Excel workbook of several sheets: the one read, the first.
  const firstSheetOnly = report?.notices?.firstSheetOnly;
  // What the shown report says, when it is one of the sentences the dialog knows.
  const appliedDates = dateReadingOf(dateNotice);
  const appliedAmounts = amountReadingOf(amountNotice);
  // A file refused for its header ignores nothing: the header error already names the unknown columns.
  const headerRefused = (report?.errors ?? []).some((e) => e.row < 2);
  const ignoredColumns = headerRefused ? [] : report?.ignoredColumns ?? [];
  // Shown with the check, before the load: the rows import as the warnings say.
  const warnings = report?.dryRun ? report.warnings ?? [] : [];
  // A dry run is re-checked and then loaded; a finished import only reports its outcome.
  const completed = !!report && report.ok && !report.dryRun;

  const reset = useCallback(() => {
    setFile(null);
    setReport(null);
    setDateOrder(null);
    setAmountReading(null);
    setRequestError(null);
    setLoading(false);
    setHover(false);
    setUnmatched([]);
    setMatchesOpen(false);
  }, []);

  // A check answers for the choices it was made with: another choice asks for another check.
  const tooLarge = !!file && !!maxSize && file.size > maxSize.bytes;
  const asked = JSON.stringify(params ?? {});
  React.useEffect(() => { setReport(null); }, [asked]);

  const chooseFile = (next: File | null | undefined) => {
    if (!next) return;
    // A new file decides its own reading: the next check starts from the server's choice.
    setDateOrder(null);
    setAmountReading(null);
    // The report, the error and the matches undone were about the previous file.
    setReport(null);
    setRequestError(null);
    setUnmatched([]);
    setMatchesOpen(false);
    setFile(next);
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setHover(false);
    chooseFile(e.dataTransfer.files?.[0]);
  };

  const onPick = () => inputRef.current?.click();
  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    chooseFile(e.target.files?.[0] || null);
  };

  /** `chosen` carries the reading a switch, or the matches an Undo, just picked, before the state has caught up. */
  const upload = async (
    dryRun: boolean,
    chosen: { dateOrder?: DateReading | null; decimalMark?: AmountReading | null; unmatched?: UndoneMatch[] } = {},
  ) => {
    if (!file || tooLarge) return;
    setLoading(true);
    setReport(null);
    setRequestError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      // In the form, never in the address: they hold values of the file.
      const undone = chosen.unmatched ?? unmatched;
      if (undone.length > 0) fd.append('unmatched', JSON.stringify(undone.map(({ column, value }) => ({ column, value }))));
      const queryParams: Record<string, string | number | boolean | null | undefined> = {
        ...(params ?? {}),
        language,
        dryRun,
      };
      // Keep the reading the shown report applied, so the load repeats the dry run.
      const order = chosen.dateOrder ?? dateOrder ?? appliedDates;
      const mark = chosen.decimalMark ?? amountReading ?? appliedAmounts;
      if (order) queryParams.dateOrder = order;
      if (mark) queryParams.decimalMark = mark;
      const res = await api.post(`${endpoint}/import`, fd, { params: queryParams });
      const data = res.data as ImportReport;
      setReport(data);
      if (!dryRun && (data as any)?.ok) {
        onImported?.();
      }
    } catch (e) {
      console.error('Import failed', e);
      const refusedForSize = (e as { response?: { status?: number } }).response?.status === 413;
      setRequestError(refusedForSize && maxSize ? maxSize.message : getApiErrorMessage(e, t, t('csv.fileNotFormatted')));
    } finally {
      setLoading(false);
    }
  };

  // A switch checks the file again, so the report always matches what Load sends.
  const switchDates = () => {
    if (!appliedDates) return;
    const next: DateReading = appliedDates === 'day-first' ? 'month-first' : 'day-first';
    setDateOrder(next);
    if (report?.dryRun) void upload(true, { dateOrder: next });
  };
  const switchAmounts = () => {
    if (!appliedAmounts) return;
    // Keep the date order the check applied when switching amounts.
    const order = dateOrder ?? appliedDates;
    if (!dateOrder && order) setDateOrder(order);
    const next: AmountReading = appliedAmounts === 'comma' ? 'dot' : 'comma';
    setAmountReading(next);
    if (report?.dryRun) void upload(true, { dateOrder: order, decimalMark: next });
  };

  // An Undo checks the file again without that match, with the reading the shown check applied.
  const undo = (entry: UndoneMatch) => {
    const next = [...unmatched, { column: entry.column, value: entry.value, name: entry.name, origin: entry.origin }];
    setUnmatched(next);
    void upload(true, { unmatched: next });
  };
  // Match again: the file checked again with that value matched as before.
  const redo = (entry: UndoneMatch) => {
    const next = unmatched.filter((item) => !(item.column === entry.column && item.value === entry.value));
    setUnmatched(next);
    void upload(true, { unmatched: next });
  };
  const matches = report?.matches ?? [];
  const refusedProposals = report?.refusedProposals ?? [];

  const canLoad = useMemo(() => !!report && (report as any).ok && (report as any).dryRun, [report]);

  const downloadTemplate = async () => {
    setRequestError(null);
    try {
      const queryParams = { ...(params ?? {}), language, scope: 'template' };
      const res = await api.get(`${endpoint}/export`, { params: queryParams, responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const disposition = (res.headers?.['content-disposition'] ?? res.headers?.['Content-Disposition']) as string | undefined;
      let filename = 'template.csv';
      if (disposition) {
        const match = /filename="?([^"]+)"?/i.exec(disposition);
        if (match?.[1]) filename = match[1];
      }
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Template download failed', e);
      setRequestError(await csvRequestErrorMessage(e, t, t('messages.exportFailed')));
    }
  };

  const title = titleProp || t(workbook ? 'buttons.import' : 'csv.importTitle');

  return (
    <KanapDialog
      open={open}
      title={title}
      titleAdornment={importFollowsClearingRule(endpoint) ? <InfoHint text={t('csv.clearingRule')} /> : undefined}
      onClose={onClose}
      onExited={reset}
      cancelLabel={t('buttons.close')}
      secondaryActions={preflight ? (
        <Button variant="action" onClick={() => upload(true)} disabled={!file || tooLarge || loading}>{t('csv.preflightCheck')}</Button>
      ) : undefined}
      onSave={() => upload(false)}
      saveLabel={preflight ? t('csv.load') : t('buttons.upload')}
      saveDisabled={!file || tooLarge || loading || (preflight && !canLoad)}
      sx={{ maxWidth: 600 }}
    >
        <Typography variant="body2" sx={{ mb: 2 }}>
          {t(flexibleFormat
            ? (workbook ? 'csv.uploadDescriptionFlexibleWorkbook' : 'csv.uploadDescriptionFlexible')
            : (workbook ? 'csv.uploadDescriptionWorkbook' : 'csv.uploadDescription'))}
        </Typography>
        {hintList && hintList.items.length > 0 && (
          <Box sx={{ mb: 2 }}>
            {hintList.intro ? <Typography variant="body2" sx={{ mb: 0.5 }}>{hintList.intro}</Typography> : null}
            <Box component="ul" sx={{ m: 0, pl: 2.25 }}>
              {hintList.items.map((item) => (
                <Typography component="li" key={item} variant="body2">{item}</Typography>
              ))}
            </Box>
          </Box>
        )}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1, mb: 2 }}>
          <Button
            variant="text"
            size="small"
            startIcon={<DownloadIcon />}
            onClick={downloadTemplate}
          >
            {t('csv.downloadTemplate')}
          </Button>
          {hint && <InfoHint text={hint} />}
          {example && <ImportExampleButton example={example} onError={setRequestError} />}
        </Box>
        <Divider sx={{ mb: 2 }} />
        {options}
        <Box
          onDragOver={(e) => { e.preventDefault(); setHover(true); }}
          onDragLeave={() => setHover(false)}
          onDrop={onDrop}
          sx={{
            border: '2px dashed',
            borderColor: hover ? 'primary.main' : 'divider',
            borderRadius: 1,
            p: 3,
            textAlign: 'center',
            cursor: 'pointer',
          }}
          onClick={onPick}
        >
          <Typography>{file ? file.name : t(workbook ? 'csv.dragDropFileOrClick' : 'csv.dragDropOrClick')}</Typography>
          <input type="file" ref={inputRef} onChange={onFileChange} hidden accept={accept} />
        </Box>
        {loading && <LinearProgress sx={{ mt: 2 }} />}
        {tooLarge && <Alert severity="error" sx={{ mt: 2 }}>{maxSize!.message}</Alert>}
        {requestError && <Alert severity="error" sx={{ mt: 2 }}>{requestError}</Alert>}
        {report && !completed && (dateNotice || amountNotice || ignoredColumns.length > 0 || firstSheetOnly !== undefined) && (
          <Box sx={{ mt: 2, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {dateNotice && (
              <NoticeLine
                text={appliedDates ? t(appliedDates === 'day-first' ? `${K}datesDayFirst` : `${K}datesMonthFirst`) : dateNotice}
                action={appliedDates && report.dryRun ? t(appliedDates === 'day-first' ? `${K}readMonthFirst` : `${K}readDayFirst`) : null}
                onAction={switchDates}
                disabled={loading}
              />
            )}
            {amountNotice && (
              <NoticeLine
                text={appliedAmounts ? t(appliedAmounts === 'comma' ? `${K}amountsComma` : `${K}amountsDot`) : amountNotice}
                action={appliedAmounts && report.dryRun ? t(appliedAmounts === 'comma' ? `${K}readDecimalDot` : `${K}readDecimalComma`) : null}
                onAction={switchAmounts}
                disabled={loading}
              />
            )}
            {ignoredColumns.length > 0 && (
              <NoticeLine text={t('csv.ignoredColumns', { columns: ignoredColumns.join(', ') })} action={null} />
            )}
            {firstSheetOnly !== undefined && (
              <NoticeLine text={t(`${K}firstSheetOnly`, { name: firstSheetOnly })} action={null} />
            )}
          </Box>
        )}
        {report && (
          <Box sx={{ mt: 2 }}>
            {(report as any).ok ? (
              <Alert severity="success">
                {summary ? summary(report) : preflight ? (
                  (report as any).dryRun ? (
                    <>{t('csv.preflightOk', { count: (report as any).total ?? 0, inserted: (report as any).inserted, updated: (report as any).updated })}</>
                  ) : (
                    <>{loadedSummary(report, t)}</>
                  )
                ) : (
                  <>{t('csv.uploadCompleted')}</>
                )}
                {!summary && report.dryRun && typeof report.unchanged === 'number' && (
                  <Box component="span" sx={{ display: 'block' }}>{t('csv.rowsUnchanged', { count: report.unchanged })}</Box>
                )}
                {report.dryRun && (report.cleared ?? 0) > 0 && (
                  <Box component="span" sx={{ display: 'block' }}>{t('csv.valuesWillBeClearedSentence', { count: report.cleared })}</Box>
                )}
              </Alert>
            ) : (
              <Alert severity="error">{t(refusedFileHeading(report.errors ?? []))}</Alert>
            )}
            {(report as any).errors && (report as any).errors.length > 0 && (
              <Box sx={{ mt: 1 }}>
                {(report as any).errors.slice(0, 5).map((err: any, i: number) => (
                  <Typography key={i} variant="body2">{rowErrorText(err, t, entity)}</Typography>
                ))}
                {(report as any).errors.length > 5 && (
                  <Typography variant="caption">{t('csv.andMoreErrors', { count: (report as any).errors.length - 5 })}</Typography>
                )}
              </Box>
            )}
            {refusedForHeader(report.errors) && (
              <ImportHeaderHelp
                entity={entity}
                file={file}
                request={title}
                onDownloadTemplate={() => { void downloadTemplate(); }}
                onLeave={onClose}
              />
            )}
            {warnings.length > 0 && (
              <Alert severity="warning" sx={{ mt: 1 }} data-testid="csv-import-warnings">
                {warnings.slice(0, 5).map((warning, i) => (
                  <Box key={i} component="span" sx={{ display: 'block' }}>{rowErrorText(warning, t, entity)}</Box>
                ))}
                {warnings.length > 5 && (
                  <Box component="span" sx={{ display: 'block' }}>{t('csv.andMoreErrors', { count: warnings.length - 5 })}</Box>
                )}
              </Alert>
            )}
            {/* Under the warnings: the names found beyond case, undone on the check only. */}
            {(matches.length > 0 || refusedProposals.length > 0 || (report.dryRun && unmatched.length > 0)) && (
              <Box sx={{ mt: 1.5 }}>
                <ImportMatchesView
                  matches={matches}
                  matchesTotal={report.matchesTotal}
                  refusedProposals={refusedProposals}
                  refusedTotal={report.refusedProposalsTotal}
                  columnName={(column) => csvFieldLabel(t, entity, { csvColumn: column, label: column })}
                  open={matchesOpen}
                  onToggle={() => setMatchesOpen((open) => !open)}
                  onUndo={report.dryRun ? undo : undefined}
                  undone={unmatched}
                  onRedo={report.dryRun ? redo : undefined}
                  disabled={loading}
                />
              </Box>
            )}
          </Box>
        )}
    </KanapDialog>
  );
}

function ActionLink({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <Button
      type="button"
      variant="text"
      size="small"
      onClick={onClick}
      disabled={disabled}
      sx={{ p: 0, minWidth: 0, fontSize: 12, fontWeight: 400, textTransform: 'none', lineHeight: 1.4, whiteSpace: 'nowrap', '&:hover': { bgcolor: 'transparent', textDecoration: 'underline' } }}
    >
      {children}
    </Button>
  );
}

function NoticeLine({ text, action, onAction, disabled }: { text: string; action: string | null; onAction?: () => void; disabled?: boolean }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25 }}>
      <Typography sx={{ fontSize: 13, color: 'kanap.text.primary' }}>{text}</Typography>
      {action && onAction && <ActionLink onClick={onAction} disabled={disabled}>{action}</ActionLink>}
    </Box>
  );
}
