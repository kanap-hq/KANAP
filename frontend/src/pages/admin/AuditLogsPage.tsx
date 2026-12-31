import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Stack,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import PageHeader from '../../components/PageHeader';
import KanapDialog from '../../components/design/KanapDialog';
import ServerDataGrid, { EnhancedColDef } from '../../components/ServerDataGrid';
import ForbiddenPage from '../ForbiddenPage';
import { useAuth } from '../../auth/AuthContext';
import { useAuditLogReadable } from '../../auth/dataAccess';
import api from '../../api';
import CheckboxSetFilter from '../../components/CheckboxSetFilter';
import CheckboxSetFloatingFilter from '../../components/CheckboxSetFloatingFilter';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDateTime } from '../../lib/dateFormat';
import { getWithListContext, withListContext } from '../../lib/listContext';
import { downloadBlob, extractFilenameFromDisposition } from '../../utils/downloadBlob';
import ExportFormatButton from '../../components/csv/ExportFormatButton';
import type { ExportFormat } from '../../components/csv/exportFormat';
import {
  AUTH_EVENT_TABLE,
  EXPORT_EVENT_TABLE,
  IMPORT_EVENT_TABLE,
  auditDataListLabel,
  auditOriginLabel,
  auditReasonLabel,
  auditSearchParams,
  auditTableFilterLabel,
  auditTableLabel,
  auditUserLabel,
  type Translate,
} from '../../lib/audit/auditLogLabels';
import {
  auditCatalogList,
  auditFields as buildAuditFields,
  auditHasNonObjectPayload,
  auditRecordLabel,
  auditRowField,
  auditSnapshot,
  sortAuditFields,
  type AuditFields,
  type AuditLinkedRecord,
  type AuditReferencedRecord,
  type AuditValueContext,
} from '../../lib/audit/auditLogValues';
import { AuditFieldsTable, AuditHistoryTable, type AuditHistoryPresentation } from '../../components/history/AuditFieldsTable';
import { historyCatalogs, isItCatalogList, useCatalogLabel } from '../../components/history/useCatalogLabel';

type AuditLogItem = {
  id: string;
  tenant_id: string;
  table_name: string;
  record_id: string | null;
  action: string;
  before_json: any | null;
  after_json: any | null;
  user_id: string | null;
  user_email: string | null;
  user_name: string | null;
  source: string;
  source_ref: string | null;
  created_at: string;
  /** Only on the detail of a budget line's link entry: the linked records by id. */
  linked_records?: Record<string, AuditLinkedRecord>;
  /** Only on the detail: the records the entry names, by id, under the reader's rights. */
  referenced_records?: Record<string, AuditReferencedRecord>;
  /** Only on the detail of a child row: the record it belongs to (a person's roles: the person). */
  record_parent?: AuditReferencedRecord;
  /** Only on the detail of a child row the field table cannot read: the row as its record's History tab presents it. */
  history?: AuditHistoryPresentation;
};

/** The header the server sets on an export that stopped at its row limit (the limit). */
const EXPORT_TRUNCATED_HEADER = 'x-export-truncated';
/** Plain text in the secondary colour, like the other text columns of the grid. */
const SECONDARY_CELL_STYLE: Record<string, string> = { color: 'var(--kanap-text-secondary)' };

/** A raw payload: a long line wraps inside its pane, which scrolls down, never past the dialog's edge. */
const RAW_JSON_SX = {
  m: 0,
  p: 2,
  borderRadius: 1,
  border: (theme: { palette: { divider: string } }) => `1px solid ${theme.palette.divider}`,
  backgroundColor: 'background.default',
  overflow: 'auto',
  maxHeight: 420,
  fontSize: 12,
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
} as const;

function formatJson(value: any): string {
  if (value == null) return 'null';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function RawJsonBlocks({ before, after, t }: { before: unknown; after: unknown; t: Translate }) {
  return (
    <Box
      sx={{
        display: 'grid',
        // `minmax(0, 1fr)`: a column never grows past its share for a long line.
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
        gap: 2,
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('auditLogs.details.before')}</Typography>
        <Box component="pre" sx={RAW_JSON_SX}>{formatJson(before)}</Box>
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('auditLogs.details.after')}</Typography>
        <Box component="pre" sx={RAW_JSON_SX}>{formatJson(after)}</Box>
      </Box>
    </Box>
  );
}

export default function AuditLogsPage() {
  const { hasLevel } = useAuth();
  const auditLogReadable = useAuditLogReadable();
  const { t } = useTranslation(['admin']);
  const locale = useLocale();
  const [open, setOpen] = React.useState(false);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [selectedRow, setSelectedRow] = React.useState<AuditLogItem | null>(null);
  const [showRaw, setShowRaw] = React.useState(false);
  const lastQueryRef = React.useRef<{ sort: string; filterModel: any; q: string } | null>(null);
  const [exporting, setExporting] = React.useState(false);
  const [exportNotice, setExportNotice] = React.useState<{ severity: 'info' | 'error'; text: string } | null>(null);

  // The rows the list shows (its filters, search and sort), as a CSV file or a workbook made by the server.
  const handleExport = React.useCallback(async (format: ExportFormat) => {
    setExporting(true);
    setExportNotice(null);
    try {
      const state = lastQueryRef.current;
      const params: Record<string, unknown> = { format };
      if (state?.sort) params.sort = state.sort;
      if (state?.q) Object.assign(params, { q: state.q }, auditSearchParams(state.q, t));
      if (state?.filterModel && Object.keys(state.filterModel).length > 0) params.filters = JSON.stringify(state.filterModel);
      // Filters too long for a URL go as the list's saved context.
      const sent = await withListContext('/audit-logs', params);
      const res = await api.get<Blob>('/audit-logs/export', { params: sent, responseType: 'blob' });
      const headers = (res.headers ?? {}) as Record<string, unknown>;
      const disposition = (headers['content-disposition'] ?? headers['Content-Disposition']) as string | undefined;
      const filename = extractFilenameFromDisposition(disposition) || `audit-log.${format}`;
      downloadBlob(res.data instanceof Blob ? res.data : new Blob([res.data]), filename);
      const limit = Number(headers[EXPORT_TRUNCATED_HEADER] ?? headers['X-Export-Truncated']);
      if (Number.isFinite(limit) && limit > 0) {
        setExportNotice({ severity: 'info', text: t('auditLogs.export.truncated', { limit: limit.toLocaleString(locale) }) });
      }
    } catch (error: any) {
      const status = error?.response?.status;
      setExportNotice({ severity: 'error', text: t(status === 429 ? 'auditLogs.export.tooMany' : 'auditLogs.export.failed') });
    } finally {
      setExporting(false);
    }
  }, [locale, t]);

  const detailQuery = useQuery({
    queryKey: ['audit-log-entry', selectedId],
    queryFn: async () => {
      if (!selectedId) throw new Error('Missing audit log id');
      const res = await api.get<AuditLogItem>(`/audit-logs/${selectedId}`);
      return res.data;
    },
    enabled: open && !!selectedId,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  const detail = detailQuery.data ?? selectedRow;
  // The rows in alphabetical order of their label, in the reader's language.
  const fields = React.useMemo<AuditFields>(
    () => sortAuditFields(buildAuditFields(detail), t, locale, detail?.table_name || undefined),
    [detail, t, locale],
  );
  // A child row the field table cannot read comes presented as its record's History tab presents it.
  const history = detailQuery.data?.history;
  const rawPayload = React.useMemo(() => !history && auditHasNonObjectPayload(detail), [detail, history]);
  const rawVisible = rawPayload || showRaw;
  const recordLabel = detail ? auditRecordLabel(detail, t) : null;
  // An export or an import names its list in place of a table.
  const dataEvent = detail?.table_name === EXPORT_EVENT_TABLE || detail?.table_name === IMPORT_EVENT_TABLE;
  const dataList = auditDataListLabel(detail, t);
  const origin = auditOriginLabel(detail, t);

  // The people the detail names come with it (`referenced_records`): no lookup a reader of the log
  // may be refused, and no id ever reaches the cells.
  const snapshot = React.useMemo(() => auditSnapshot(detail), [detail]);
  // The workspace's own labels of its catalog values, read only when a row names such a value; for
  // a child row presented as its record's History tab, the catalogs of that record's history.
  // The classification catalog is read only by those its route lets read it (the applications or
  // the infrastructure): for anyone else its levels read as shipped.
  const readsClassification = hasLevel('applications', 'reader') || hasLevel('infrastructure', 'reader');
  const catalogs = React.useMemo(() => {
    if (history) {
      const needed = historyCatalogs(history.table);
      return { it: open && needed.it, classification: open && readsClassification && needed.classification };
    }
    const lists = fields.rows
      .map((row) => auditCatalogList(auditRowField(row), detail?.table_name || undefined))
      .filter((list): list is NonNullable<typeof list> => list !== null);
    return { it: open && lists.some(isItCatalogList), classification: open && readsClassification && lists.some((list) => !isItCatalogList(list)) };
  }, [fields, detail?.table_name, open, history, readsClassification]);
  const catalogLabel = useCatalogLabel(catalogs);
  // The linked records of a budget line's link entry come with the detail, never from the list row.
  const linkedRecords = detailQuery.data?.linked_records;
  const referencedRecords = detailQuery.data?.referenced_records;
  const valueContext = React.useMemo<AuditValueContext>(
    () => ({ locale, t, snapshot, table: detail?.table_name || undefined, catalogLabel, linkedRecords, referencedRecords }),
    [locale, t, snapshot, detail?.table_name, catalogLabel, linkedRecords, referencedRecords],
  );

  const getFilterValues = React.useCallback((field: 'table_name' | 'action' | 'source') => {
    return async ({ context }: any) => {
      const queryState = context?.getQueryState?.() ?? {};
      const filters = { ...(queryState.filters || {}) };
      delete filters[field];
      const params: Record<string, any> = {
        fields: field,
      };
      if (queryState.q) Object.assign(params, { q: queryState.q }, auditSearchParams(queryState.q, t));
      if (Object.keys(filters).length > 0) {
        params.filters = JSON.stringify(filters);
      }
      const res = await getWithListContext(`/audit-logs/filter-values`, params);
      const values = (res.data?.[field] || []) as Array<string | null>;
      return values.map((value) => ({ value }));
    };
  }, [t]);
  // A search also finds the tables whose label, in the reader's language, holds the text.
  const searchParams = React.useCallback((q: string) => auditSearchParams(q, t), [t]);

  const columns = React.useMemo<EnhancedColDef<AuditLogItem>[]>(() => {
    return [
      {
        field: 'created_at',
        headerName: t('auditLogs.columns.date'),
        width: 180,
        filter: 'agDateColumnFilter',
        valueFormatter: (p: any) => formatShortDateTime(p.value as string | null, locale),
      },
      {
        field: 'table_name',
        headerName: t('auditLogs.columns.table'),
        width: 160,
        filter: CheckboxSetFilter,
        floatingFilterComponent: CheckboxSetFloatingFilter,
        filterParams: {
          getValues: getFilterValues('table_name'),
          labelFormatter: (value: string | null) => auditTableFilterLabel(value, t),
        },
        valueFormatter: (p: any) => auditTableLabel(p.data, t),
      },
      {
        field: 'action',
        headerName: t('auditLogs.columns.action'),
        width: 130,
        filter: CheckboxSetFilter,
        floatingFilterComponent: CheckboxSetFloatingFilter,
        filterParams: {
          getValues: getFilterValues('action'),
          labelFormatter: (value: string | null) => (value ? t(`auditLogs.actions.${value}`, { defaultValue: value }) : t('auditLogs.shared.empty')),
          searchable: false,
        },
        valueFormatter: (p: any) => {
          const value = String(p.value || '').toLowerCase();
          return value ? t(`auditLogs.actions.${value}`, { defaultValue: value }) : t('auditLogs.shared.empty');
        },
        cellStyle: SECONDARY_CELL_STYLE,
      },
      {
        field: 'source',
        headerName: t('auditLogs.columns.source'),
        width: 130,
        filter: CheckboxSetFilter,
        floatingFilterComponent: CheckboxSetFloatingFilter,
        filterParams: {
          getValues: getFilterValues('source'),
          labelFormatter: (value: string | null) => t(`auditLogs.sources.${value || 'system'}`, { defaultValue: value || 'system' }),
          searchable: false,
        },
        valueFormatter: (p: any) => {
          const value = String(p.value || 'system').toLowerCase();
          return t(`auditLogs.sources.${value}`, { defaultValue: value });
        },
        cellStyle: SECONDARY_CELL_STYLE,
      },
      {
        field: 'record_id',
        headerName: t('auditLogs.columns.recordId'),
        width: 170,
        defaultHidden: true,
        cellStyle: { fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace", fontSize: '12px', color: 'var(--kanap-text-secondary)', fontVariantNumeric: 'tabular-nums' },
        valueFormatter: (p: any) => {
          const value = String(p.value || '');
          if (!value) return '';
          return value.length > 12 ? `${value.slice(0, 8)}...` : value;
        },
      },
      {
        field: 'user_email',
        headerName: t('auditLogs.columns.user'),
        width: 220,
        valueGetter: (p: any) => auditUserLabel(p.data, t),
      },
      {
        field: 'user_id',
        headerName: t('auditLogs.columns.userId'),
        width: 220,
        defaultHidden: true,
        cellStyle: { fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace", fontSize: '12px', color: 'var(--kanap-text-secondary)', fontVariantNumeric: 'tabular-nums' },
      },
      {
        field: 'user_name',
        headerName: t('auditLogs.columns.userName'),
        width: 180,
        defaultHidden: true,
      },
      {
        field: 'source_ref',
        headerName: t('auditLogs.columns.sourceRef'),
        width: 220,
        defaultHidden: true,
        // A sign-in or session reason reads as text; other references stay technical.
        valueFormatter: (p: any) => auditReasonLabel(p.data, t),
        cellStyle: (p: any): Record<string, string> => (p.data?.table_name === AUTH_EVENT_TABLE
          ? { color: 'var(--kanap-text-secondary)' }
          : { fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace", fontSize: '12px', color: 'var(--kanap-text-secondary)', fontVariantNumeric: 'tabular-nums' }),
      },
      {
        field: 'tenant_id',
        headerName: t('auditLogs.columns.tenantId'),
        width: 220,
        defaultHidden: true,
        cellStyle: { fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace", fontSize: '12px', color: 'var(--kanap-text-secondary)', fontVariantNumeric: 'tabular-nums' },
      },
    ];
  }, [getFilterValues, locale, t]);

  if (!hasLevel('organization', 'reader')) {
    return <ForbiddenPage resource="organization" level="reader" />;
  }
  // The server reserves the audit log to people with access to all data, reads included.
  if (!auditLogReadable) {
    return <ForbiddenPage />;
  }

  return (
    <>
      <PageHeader
        title={t('auditLogs.title')}
        actions={(
          <ExportFormatButton label={t('common:export.button')} onExport={handleExport} disabled={exporting} />
        )}
      />
      {exportNotice && (
        <Alert severity={exportNotice.severity} onClose={() => setExportNotice(null)} sx={{ mb: 1 }}>
          {exportNotice.text}
        </Alert>
      )}
      <ServerDataGrid<AuditLogItem>
        columns={columns}
        endpoint="/audit-logs"
        queryKey="audit-logs"
        getRowId={(row) => row.id}
        cacheBlockSize={100}
        enablePagination
        paginationPageSize={100}
        enableSearch
        searchParams={searchParams}
        defaultSort={{ field: 'created_at', direction: 'DESC' }}
        columnPreferencesKey="admin-audit-logs"
        enableColumnChooser={true}
        defaultHiddenColumns={['record_id', 'user_id', 'user_name', 'source_ref', 'tenant_id']}
        initialState={{
          sort: { sortModel: [{ colId: 'created_at', sort: 'desc' }] },
        }}
        onQueryStateChange={(state) => {
          lastQueryRef.current = { sort: state.sort, q: state.q || '', filterModel: state.filterModel || {} };
        }}
        onCellClicked={(e: any) => {
          if (!e?.data?.id) return;
          setSelectedRow(e.data as AuditLogItem);
          setSelectedId(String(e.data.id));
          setShowRaw(false);
          setOpen(true);
        }}
      />

      <KanapDialog
        open={open}
        title={t('auditLogs.details.title')}
        onClose={() => setOpen(false)}
        onSave={() => setOpen(false)}
        showSave={false}
        cancelLabel={t('common:buttons.close')}
        sx={{ maxWidth: 880 }}
      >
        {detailQuery.isLoading && (
          <Box sx={{ py: 4, display: 'flex', justifyContent: 'center' }}>
            <CircularProgress size={24} />
          </Box>
        )}

        {detailQuery.isError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {t('auditLogs.messages.loadDetailsFailed')}
          </Alert>
        )}

        {detail && !detailQuery.isLoading && (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap alignItems="center">
              <Typography variant="body2" color="text.secondary">{t('auditLogs.details.date', { value: formatShortDateTime(detail.created_at, locale) })}</Typography>
              {!dataEvent && <Typography variant="body2" color="text.secondary">{t('auditLogs.details.table', { value: auditTableFilterLabel(detail.table_name, t) })}</Typography>}
              {dataEvent && dataList && <Typography variant="body2" color="text.secondary">{t(`auditLogs.details.${detail.table_name === EXPORT_EVENT_TABLE ? 'exported' : 'imported'}`, { value: dataList })}</Typography>}
              <Typography variant="body2" color="text.secondary">{t('auditLogs.details.action', { value: t(`auditLogs.actions.${detail.action}`, { defaultValue: detail.action }) })}</Typography>
              <Typography variant="body2" color="text.secondary">{t(origin ? 'auditLogs.details.sourceOrigin' : 'auditLogs.details.source', { value: t(`auditLogs.sources.${detail.source || 'system'}`, { defaultValue: detail.source || 'system' }), origin })}</Typography>
              {detail.source_ref && detail.table_name === AUTH_EVENT_TABLE && <Typography variant="body2" color="text.secondary">{t('auditLogs.details.reason', { value: auditReasonLabel(detail, t) })}</Typography>}
              {recordLabel && <Typography component="span" variant="body2" color="text.secondary">{t('auditLogs.details.record', { value: recordLabel.text })}</Typography>}
              <Typography variant="body2" color="text.secondary">{t('auditLogs.details.user', { value: auditUserLabel(detail, t) })}</Typography>
            </Stack>

            {rawPayload ? (
              <RawJsonBlocks before={detail.before_json} after={detail.after_json} t={t} />
            ) : (
              <>
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>{t('auditLogs.details.fields')}</Typography>
                  {history ? (
                    <AuditHistoryTable presentation={history} t={t} context={valueContext} />
                  ) : fields.rows.length === 0 ? (
                    <Typography variant="body2" color="text.secondary">{t('auditLogs.details.noFieldChanges')}</Typography>
                  ) : (
                    <AuditFieldsTable fields={fields} t={t} context={valueContext} />
                  )}
                  <Box sx={{ mt: 1 }}>
                    <Button
                      size="small"
                      variant="text"
                      onClick={() => setShowRaw((value) => !value)}
                      aria-expanded={rawVisible}
                    >
                      {rawVisible ? t('auditLogs.details.hideRawData') : t('auditLogs.details.rawData')}
                    </Button>
                  </Box>
                </Box>

                {rawVisible && <RawJsonBlocks before={detail.before_json} after={detail.after_json} t={t} />}
              </>
            )}
          </Stack>
        )}
      </KanapDialog>
    </>
  );
}
