import React from 'react';
import { Alert, Box, Button, Typography } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { inventoryApi, type InventoryReportRow } from '../../../api/endpoints/inventory';
import { KanapDialog } from '../../../components/design';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import ApplicationSummary, { ReadingSummary } from './ApplicationSummary';
import { K, sourceName } from './inventoryText';
import { Pager } from './ReviewTable';
import { INVENTORY_KEY } from './useInventoryDecisions';

const LIMIT = 20;

const rowSx = (theme: Theme) => ({
  display: 'block', width: '100%', p: '8px 4px', border: 0, borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
  bgcolor: 'transparent', color: theme.palette.kanap.text.primary, font: 'inherit', fontSize: 13, textAlign: 'left', cursor: 'pointer',
  '&:hover, &:focus-visible': { bgcolor: theme.palette.kanap.bg.hover },
});

/** The readings and the applications already done, each one with its report. */
export default function ReportsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const [page, setPage] = React.useState(1);
  const [open, setOpen] = React.useState<InventoryReportRow | null>(null);
  const list = useQuery({ queryKey: [...INVENTORY_KEY, 'reports', page], queryFn: () => inventoryApi.reports({ page, limit: LIMIT }) });
  const one = useQuery({ queryKey: [...INVENTORY_KEY, 'report', open?.id], queryFn: () => inventoryApi.report(open!.id), enabled: !!open });

  const title = (row: InventoryReportRow) => (
    row.kind === 'apply' ? t(`${K}reports.apply`)
      : row.filename ? t(`${K}reports.readFile`, { filename: row.filename })
        : t(`${K}reports.read`, { source: row.source ? sourceName(t, row.source) : '' })
  );
  const when = (row: InventoryReportRow) => {
    const date = formatShortDateTime(row.at, locale);
    return row.by ? t(`${K}reports.by`, { date, name: row.by }) : date;
  };
  const counted = (key: string, count: number) => `${new Intl.NumberFormat(locale).format(count)} ${t(`${K}${key}`, { count })}`;
  /** What a reading or an application changed; a count of zero is left out, and nothing at all is said. */
  const summary = (row: InventoryReportRow) => {
    const changes = (row.kind === 'read'
      ? [row.counts.added > 0 && counted('reports.added', row.counts.added), row.counts.updated > 0 && counted('reports.updated', row.counts.updated), row.counts.missing > 0 && counted('reports.missing', row.counts.missing)]
      : [
        row.counts.servers_created > 0 && counted('apply.serversCreated', row.counts.servers_created),
        row.counts.technologies > 0 && counted('apply.technologies', row.counts.technologies),
        row.counts.links_created > 0 && counted('apply.linksCreated', row.counts.links_created),
        row.counts.links_updated > 0 && counted('apply.linksUpdated', row.counts.links_updated),
        row.counts.operating_systems > 0 && counted('apply.operatingSystems', row.counts.operating_systems),
        (row.counts.servers_completed ?? 0) > 0 && counted('apply.completed', row.counts.servers_completed ?? 0),
        row.counts.applications > 0 && counted('apply.applications', row.counts.applications),
        row.counts.refused > 0 && counted('reports.refused', row.counts.refused),
      ]).filter(Boolean);
    return [row.kind === 'read' && counted('reports.servers', row.counts.servers), ...(changes.length > 0 ? changes : [t(`${K}reports.noChange`)])].filter(Boolean).join(', ');
  };

  const failed = open ? one.isError : list.isError;
  return (
    <KanapDialog
      open
      title={open ? title(open) : t(`${K}reports.title`)}
      subtitle={open ? when(open) : undefined}
      onClose={onClose}
      onSave={onClose}
      showSave={false}
      cancelLabel={t('common:buttons.close')}
      footerLeft={open ? <Button variant="action" onClick={() => setOpen(null)}>{t(`${K}reports.back`)}</Button> : undefined}
      sx={{ maxWidth: 620 }}
    >
      {failed && <Alert severity="error">{t(`${K}reports.loadFailed`)}</Alert>}
      {open ? one.data && (
        one.data.kind === 'apply' ? <ApplicationSummary plan={one.data} /> : (
          <>
            <ReadingSummary counts={one.data.counts} />
            <Typography sx={{ mt: 1.5, fontSize: 13, color: 'kanap.text.secondary' }}>
              {t(one.data.complete ? `${K}reports.complete` : `${K}reports.partial`)}
            </Typography>
          </>
        )
      ) : list.data && (
        <>
          {list.data.items.length === 0 && <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t(`${K}reports.empty`)}</Typography>}
          {list.data.items.map((row) => (
            <Box key={row.id} component="button" type="button" onClick={() => setOpen(row)} sx={rowSx}>
              <span>{title(row)}</span>
              <Box component="span" sx={{ display: 'block', fontSize: 12, color: 'kanap.text.tertiary' }}>{when(row)}</Box>
              <Box component="span" sx={{ display: 'block', fontSize: 12, color: 'kanap.text.secondary' }}>{summary(row)}</Box>
            </Box>
          ))}
          <Box sx={{ mt: 1 }}><Pager page={page} limit={LIMIT} total={list.data.total} onPage={setPage} /></Box>
        </>
      )}
    </KanapDialog>
  );
}
