import React from 'react';
import { Box, Button, CircularProgress, Link, Typography } from '@mui/material';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { inventoryApi, type InventoryReportRow } from '../../../api/endpoints/inventory';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import ApplicationSummary, { ReadingSummary } from './ApplicationSummary';
import { K, sourceName } from './inventoryText';
import { INVENTORY_KEY } from './useInventoryDecisions';

const LIMIT = 20;

/** The whole report of an entry, read when it is opened. */
function Report({ id }: { id: string }) {
  const { t } = useTranslation(['it', 'admin']);
  const { data, isError } = useQuery({ queryKey: [...INVENTORY_KEY, 'report', id], queryFn: () => inventoryApi.report(id) });
  if (isError) return <Typography sx={{ mt: 1, fontSize: 13, color: 'kanap.text.secondary' }}>{t('admin:auditLogs.history.error')}</Typography>;
  if (!data) return <CircularProgress size={16} sx={{ mt: 1 }} />;
  return (
    <Box sx={{ mt: 1, pl: 1.5, borderLeft: '1px solid', borderColor: 'kanap.border.default' }}>
      {data.kind === 'apply' ? <ApplicationSummary plan={data} /> : (
        <>
          <ReadingSummary counts={data.counts} />
          <Typography sx={{ mt: 1, fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${K}reports.${!data.complete ? 'partial' : data.counts.servers_missing > 0 ? 'complete' : 'completeAll'}`)}</Typography>
        </>
      )}
    </Box>
  );
}

function Entry({ row }: { row: InventoryReportRow }) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const [open, setOpen] = React.useState(false);
  const title = row.kind === 'apply' ? t(`${K}reports.apply`)
    : row.filename ? t(`${K}reports.readFile`, { filename: row.filename })
      : t(`${K}reports.read`, { source: row.source ? sourceName(t, row.source) : '' });
  const counted = (key: string, count: number) => `${new Intl.NumberFormat(locale).format(count)} ${t(`${K}${key}`, { count })}`;
  /** What a reading or an application changed; a count of zero is left out, and nothing at all is said. */
  const changes = (row.kind === 'read'
    ? [row.counts.added > 0 && counted('reports.added', row.counts.added), row.counts.updated > 0 && counted('reports.updated', row.counts.updated), row.counts.missing > 0 && counted('reports.missing', row.counts.missing)]
    : [
      row.counts.servers_created > 0 && counted('apply.serversCreated', row.counts.servers_created),
      row.counts.technologies > 0 && counted('apply.technologies', row.counts.technologies),
      (row.counts.utilities ?? 0) > 0 && counted('apply.utilities', row.counts.utilities ?? 0),
      row.counts.links_created > 0 && counted('apply.linksCreated', row.counts.links_created),
      row.counts.links_updated > 0 && counted('apply.linksUpdated', row.counts.links_updated),
      (row.counts.links_removed ?? 0) > 0 && counted('apply.linksRemoved', row.counts.links_removed ?? 0),
      row.counts.operating_systems > 0 && counted('apply.operatingSystems', row.counts.operating_systems),
      (row.counts.servers_completed ?? 0) > 0 && counted('apply.completed', row.counts.servers_completed ?? 0),
      (row.counts.records_completed ?? 0) > 0 && counted('apply.identified', row.counts.records_completed ?? 0),
      (row.counts.servers_updated ?? 0) > 0 && counted('apply.updated', row.counts.servers_updated ?? 0),
      (row.counts.servers_retired ?? 0) > 0 && counted('apply.retired', row.counts.servers_retired ?? 0),
      (row.counts.applications_created ?? 0) > 0 && counted('apply.applicationsCreated', row.counts.applications_created ?? 0),
      row.counts.applications > 0 && counted('apply.applications', row.counts.applications),
      row.counts.refused > 0 && counted('reports.refused', row.counts.refused),
    ]).filter(Boolean);
  const summary = [row.kind === 'read' && counted('reports.servers', row.counts.servers), ...(changes.length > 0 ? changes : [t(`${K}reports.noChange`)])].filter(Boolean).join(', ');
  return (
    <Box component="li" sx={{ py: '10px', borderBottom: '1px solid', borderColor: 'kanap.border.soft', '&:last-of-type': { borderBottom: 0 } }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: '8px', rowGap: '2px' }}>
        <Box component="time" dateTime={row.at} sx={{ fontSize: 12, color: 'kanap.text.tertiary', fontVariantNumeric: 'tabular-nums' }}>{formatShortDateTime(row.at, locale)}</Box>
        {row.by && <Box component="span" sx={{ fontSize: 13, fontWeight: 500, color: 'kanap.text.primary' }}>{row.by}</Box>}
        <Box component="span" sx={{ minWidth: 0, fontSize: 12, color: 'kanap.text.secondary', overflowWrap: 'anywhere' }}>{title}</Box>
      </Box>
      <Box sx={{ mt: '2px', fontSize: 13, lineHeight: 1.5, color: 'kanap.text.primary' }}>
        <span>{summary}</span>{' '}
        <Link component="button" type="button" aria-expanded={open} onClick={() => setOpen(!open)} sx={{ fontSize: 12, verticalAlign: 'baseline' }}>{t(`${K}reports.${open ? 'hide' : 'show'}`)}</Link>
      </Box>
      {open && <Report id={row.id} />}
    </Box>
  );
}

/** The files loaded, the readings and the applications, in the history panel of the page (`HistoryPanelButton`), written as `RecordHistory` writes a record's. */
export default function InventoryHistory() {
  const { t } = useTranslation(['it', 'admin', 'common']);
  const list = useInfiniteQuery({
    queryKey: [...INVENTORY_KEY, 'reports'],
    queryFn: ({ pageParam }) => inventoryApi.reports({ page: pageParam, limit: LIMIT }),
    initialPageParam: 1,
    getNextPageParam: ({ page, limit, total }) => (page * limit < total ? page + 1 : undefined),
    refetchOnMount: 'always',
  });
  if (list.isLoading) return <Box sx={{ py: 2, display: 'flex', justifyContent: 'center' }}><CircularProgress size={20} /></Box>;
  if (list.isError) {
    return (
      <Box sx={{ pt: 1, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="body2" color="text.secondary">{t('admin:auditLogs.history.error')}</Typography>
        <Button size="small" variant="text" disabled={list.isFetching} onClick={() => { void list.refetch(); }}>{t('common:buttons.retry')}</Button>
      </Box>
    );
  }
  // A reading done while the panel is open moves the pages: an entry is shown once.
  const rows = Array.from(new Map((list.data?.pages ?? []).flatMap(({ items }) => items).map((row) => [row.id, row])).values());
  if (rows.length === 0) return <Typography variant="body2" color="text.secondary" sx={{ pt: 1 }}>{t('admin:auditLogs.history.empty')}</Typography>;
  return (
    <Box sx={{ pt: 1 }}>
      <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>{rows.map((row) => <Entry key={row.id} row={row} />)}</Box>
      {list.hasNextPage && (
        <Button size="small" variant="text" sx={{ mt: 1 }} disabled={list.isFetchingNextPage} onClick={() => { void list.fetchNextPage(); }}>
          {list.isFetchingNextPage ? t('common:status.loading') : t('admin:auditLogs.history.loadMore')}
        </Button>
      )}
    </Box>
  );
}
