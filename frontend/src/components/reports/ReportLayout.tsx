import { usePageTitle } from '../../tenant/workspaceTitle';
import InfoHint from '../workspace/InfoHint';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Box, Stack, Typography, IconButton, Tooltip, ThemeProvider, useTheme } from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import ImageIcon from '@mui/icons-material/Image';
import { useTranslation } from 'react-i18next';
import { FieldLabel } from '../design';
import { compactSelectMenuProps } from '../../theme/formSx';
import { lightIslandTheme } from '../../config/ThemeContext';
import { useLocale } from '../../i18n/useLocale';
import { prepareReportPrint, setReportPrinting, useReportPrinting } from './reportPrint';
import { REPORT_DATA_STATUS_CLASS } from './ReportDataStatus';
import FxMissingNotice from '../finance/FxMissingNotice';
import type { FxMissing } from '../finance/fxMissing';
import ReportExportButton, { type ReportTableExport } from './ReportExportButton';
import { subscribeStepLineHeight } from '../onboarding/stepLineHeight';
import { formatDateInWords } from '../../lib/dateFormat';

/**
 * Label-above wrapper for a filter control in a report filter bar. The charter bans
 * `FormControl` + `InputLabel` (and the `label` prop that builds one), so the label is
 * a plain block above the field, exactly like `PropertyRow` in drawers and dialogs.
 */
export function ReportFilter({
  label,
  width = 220,
  fixedWidth = false,
  children,
}: {
  label: string;
  width?: number;
  /**
   * The filter keeps `width` whatever its field holds: a multiple-choice field then sums up its
   * names as "+N" instead of widening the bar.
   */
  fixedWidth?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: width, width: fixedWidth ? width : undefined }}>
      <FieldLabel>{label}</FieldLabel>
      {children}
    </Box>
  );
}

/** Shared sizing/typography for the `<Select>` of a report filter. The theme draws the box. */
export const reportFilterSelectSx = {
  width: '100%',
  '& .MuiSelect-select': { fontSize: 13, lineHeight: 1.4 },
} as const;

/** Menu props every report filter select uses, so field and menu read as one object. */
export const reportFilterMenuProps = compactSelectMenuProps;

/**
 * Height of a report grid: everything left between its top edge and the bottom of the
 * viewport, so a report fills the screen the way the list pages do instead of showing a
 * fixed slice with empty space below. Re-measured on resize and after every render (the
 * filter bar wraps, alerts appear), and only committed when it actually moved.
 */
export function useFillViewportHeight(minHeight = 320, bottomPad = 16) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [height, setHeight] = useState<number>(minHeight);

  const measure = () => {
    const node = ref.current;
    if (!node) return;
    const { top } = node.getBoundingClientRect();
    const next = Math.max(minHeight, Math.floor(window.innerHeight - top - bottomPad));
    setHeight((prev) => (Math.abs(prev - next) > 1 ? next : prev));
  };

  // No dependency array on purpose: a re-render can move the grid (filter bar wrapping,
  // an alert appearing), and `measure` is a no-op once the value has converged.
  useEffect(measure);

  useEffect(() => {
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    // The first-steps line above the page moves the grid without a render of the report.
    const unsubscribeStepLine = subscribeStepLineHeight(onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      unsubscribeStepLine();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minHeight, bottomPad]);

  return { ref, height };
}

/** Matches `--ag-row-height` / `--ag-header-height` in `ag-grid-overrides.css`. */
const GRID_ROW_HEIGHT = 38;
const GRID_HEADER_HEIGHT = 36;

/**
 * Grid height: the screen space available, but never more than the rows actually need,
 * so a short report does not leave a tall empty grid and a long one fills the viewport.
 */
export function reportGridHeight(fillHeight: number, rowCount: number, minHeight = 320) {
  const contentHeight = GRID_HEADER_HEIGHT + Math.max(rowCount, 1) * GRID_ROW_HEIGHT + 2;
  return Math.max(minHeight, Math.min(fillHeight, contentHeight));
}

/**
 * Print mode of a report. The toolbar button, Ctrl+P and `?print=1` go through
 * `requestPrint`: switch to print mode, wait for every chart to be redrawn in the light
 * theme at its paper width and copied, then open the dialog. A print started elsewhere (browser
 * menu) still gets the switch, flushed synchronously on `beforeprint` because the browser
 * lays the pages out right after the handlers return. `afterprint` puts the screen back.
 */
function useReportPrintMode() {
  const printing = useReportPrinting();
  const requestingRef = useRef(false);

  const requestPrint = useCallback(async () => {
    if (requestingRef.current) return;
    requestingRef.current = true;
    try {
      flushSync(() => setReportPrinting(true));
      await prepareReportPrint();
      window.print();
    } finally {
      requestingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const onBeforePrint = () => flushSync(() => setReportPrinting(true));
    const onAfterPrint = () => setReportPrinting(false);
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      if (event.key !== 'p' && event.key !== 'P') return;
      event.preventDefault();
      void requestPrint();
    };
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      window.removeEventListener('keydown', onKeyDown);
      setReportPrinting(false);
    };
  }, [requestPrint]);

  return { printing, requestPrint };
}

export default function ReportLayout({
  title,
  hint,
  subtitle,
  filters,
  actions,
  tableExport,
  onExportChartPng,
  busy = false,
  fxMissing,
  tableMinWidth,
  children,
}: {
  title: string;
  /** What the report counts, on an icon beside its title. */
  hint?: string;
  subtitle?: React.ReactNode;
  filters?: React.ReactNode;
  actions?: React.ReactNode;
  /** The table export the server builds, CSV or Excel (ReportExportButton). */
  tableExport?: ReportTableExport;
  onExportChartPng?: () => void;
  /**
   * The report's numbers are loading, or are the last answer kept while new ones load: the chart
   * and the tables are dimmed (the status line is not), and the exports and the print wait.
   */
  busy?: boolean;
  /** The amounts the report's numbers leave out for lack of an exchange rate: one line under the toolbar. */
  fxMissing?: ReadonlyArray<FxMissing> | null;
  /** The least width of the plain tables placed directly in the report: a narrower screen scrolls them sideways. */
  tableMinWidth?: number;
  children: React.ReactNode;
}) {
  const { t } = useTranslation(['ops']);
  const locale = useLocale();
  const screenTheme = useTheme();
  const { printing, requestPrint } = useReportPrintMode();
  usePageTitle(title);

  // Auto-print when `?print=1` present, once the numbers are in.
  const autoPrinted = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('print') !== '1' || busy || autoPrinted.current) return undefined;
    const timer = setTimeout(() => {
      autoPrinted.current = true;
      void requestPrint();
    }, 300);
    return () => clearTimeout(timer);
  }, [requestPrint, busy]);

  const printedOn = printing
    ? formatDateInWords(new Intl.DateTimeFormat(locale, { dateStyle: 'long' }), new Date(), locale)
    : null;

  // Paper is white: the print view always uses the light palette, whatever the screen mode.
  return (
    <ThemeProvider theme={printing ? lightIslandTheme : screenTheme}>
      <Stack spacing={1.5} sx={{ width: '100%', alignSelf: 'stretch' }} className="report-print-frame">
        <Box>
          <Stack direction="row" alignItems="baseline" justifyContent="space-between" spacing={2}>
            <Typography sx={{ fontSize: 22, fontWeight: 500, lineHeight: 1.3, color: 'kanap.text.primary' }}>
              {title}
              {hint && !printing && <Box component="span" sx={{ ml: '6px' }}><InfoHint text={hint} /></Box>}
            </Typography>
            {printedOn && (
              <Typography sx={{ fontSize: 12, color: 'kanap.text.secondary', whiteSpace: 'nowrap' }}>
                {t('reports.shared.printedOn', { date: printedOn })}
              </Typography>
            )}
          </Stack>
          {subtitle && (
            <Typography sx={{ mt: 0.5, fontSize: 13, fontWeight: 400, color: 'kanap.text.secondary' }}>
              {subtitle}
            </Typography>
          )}
        </Box>
        <Box
          className="report-print-hide"
          sx={{
            bgcolor: 'kanap.bg.drawer',
            border: '1px solid',
            borderColor: 'kanap.border.soft',
            borderRadius: '8px',
            px: 2,
            py: 1.5,
          }}
        >
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ xs: 'flex-start', sm: 'flex-end' }} justifyContent="space-between">
            <Stack
              direction="row"
              spacing={2}
              useFlexGap
              alignItems="flex-end"
              sx={{ flexWrap: 'wrap', rowGap: { xs: 1, md: 1.5 } }}
            >
              {filters}
            </Stack>
            <Stack direction="row" spacing={1} alignItems="center">
              {actions}
              {tableExport && <ReportExportButton {...tableExport} disabled={busy || !!tableExport.disabled} />}
              {onExportChartPng && (
                <Tooltip title={t('reports.shared.exportChartPng')}>
                  <span>
                    <IconButton size="small" onClick={onExportChartPng} disabled={busy} aria-label={t('reports.shared.exportChartPng')} sx={{ color: 'kanap.text.secondary' }}>
                      <ImageIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              )}
              <Tooltip title={t('reports.shared.printPdf')}>
                <span>
                  <IconButton size="small" onClick={() => void requestPrint()} disabled={busy} aria-label={t('reports.shared.printReport')} sx={{ color: 'kanap.text.secondary' }}>
                    <PrintIcon fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
            </Stack>
          </Stack>
        </Box>
        {/* A note for the screen: paper carries the drawing and the date only. */}
        {!!fxMissing?.length && (
          <Box className="report-print-hide">
            <FxMissingNotice items={fxMissing} />
          </Box>
        )}
        <Box
          aria-busy={busy || undefined}
          sx={{
            [`& > :not(.${REPORT_DATA_STATUS_CLASS})`]: { transition: 'opacity 120ms', opacity: busy ? 0.45 : 1 },
            ...(tableMinWidth && !printing ? { overflowX: 'auto', '& > table': { minWidth: tableMinWidth } } : {}),
          }}
        >
          {children}
        </Box>
      </Stack>
    </ThemeProvider>
  );
}
