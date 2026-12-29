import React from 'react';
import { Alert, Box, Typography } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { inventoryApi, type InventoryServerDetail, type InventorySoftwareDetail } from '../../../api/endpoints/inventory';
import { KanapDialog } from '../../../components/design';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import { K, osText, targetName } from './inventoryText';
import { Pager } from './Pager';
import { INVENTORY_KEY, type DecisionStep } from './useInventoryDecisions';

const LIMIT = 50;
export type DetailOf = { kind: DecisionStep['kind']; id: string; name: string };

const tableSx = (theme: Theme) => ({
  width: '100%', borderCollapse: 'collapse', fontSize: 13,
  '& th': { p: '6px 8px', textAlign: 'left', fontSize: 12, fontWeight: 500, color: theme.palette.kanap.text.tertiary, borderBottom: `1px solid ${theme.palette.kanap.border.default}` },
  '& td': { p: '6px 8px', overflowWrap: 'anywhere', borderBottom: `1px solid ${theme.palette.kanap.border.soft}` },
});

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Box sx={{ '& + &': { mt: 2.5 } }}>
      <Typography component="h3" sx={{ mb: 0.75, fontSize: 13, fontWeight: 500 }}>{title}</Typography>
      {children}
    </Box>
  );
}

/** One line of a list: the servers a software runs on, or what the source says of a server, and the decisions taken. */
export default function DetailDialog({ of, onClose }: { of: DetailOf; onClose: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const [page, setPage] = React.useState(1);
  const software = useQuery({
    queryKey: [...INVENTORY_KEY, 'software-detail', of.id, page],
    queryFn: () => inventoryApi.softwareDetail(of.id, { page, limit: LIMIT }),
    enabled: of.kind === 'software',
    placeholderData: keepPreviousData,
  });
  const server = useQuery({
    queryKey: [...INVENTORY_KEY, 'server-detail', of.id, page],
    queryFn: () => inventoryApi.serverDetail(of.id, { page, limit: LIMIT }),
    enabled: of.kind === 'servers',
    placeholderData: keepPreviousData,
  });
  const data: InventorySoftwareDetail | InventoryServerDetail | undefined = of.kind === 'software' ? software.data : server.data;
  const fact = (label: string, value: string | null | undefined) => (value ? (
    <Box sx={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: 1, py: 0.25, fontSize: 13 }}>
      <Box sx={{ color: 'kanap.text.tertiary' }}>{t(`${K}detail.${label}`)}</Box>
      <Box sx={{ overflowWrap: 'anywhere' }}>{value}</Box>
    </Box>
  ) : null);
  /** "Ready, Grafana": where a decision left the row. */
  const said = (entry: InventorySoftwareDetail['history'][number]['after'] | InventoryServerDetail['history'][number]['after']) => {
    if (!entry) return '';
    const what = 'target' in entry && entry.target ? targetName(t, entry.target as Parameters<typeof targetName>[1]) : 'asset' in entry && entry.asset ? entry.asset.name : null;
    const number = 'number' in entry && entry.number ? t(`${K}detail.number`, { number: entry.number }) : null;
    return [t(`${K}detail.states.${entry.state}`, { defaultValue: entry.state }), what, number].filter(Boolean).join(', ');
  };
  return (
    <KanapDialog open title={of.name} onClose={onClose} onSave={onClose} showSave={false} cancelLabel={t('common:buttons.close')} sx={{ maxWidth: 720 }}>
      {(software.isError || server.isError) && <Alert severity="error">{t(`${K}detail.loadFailed`)}</Alert>}
      {server.data && (
        <Box sx={{ mb: 2.5 }}>
          {fact('os', osText(server.data.os))}
          {fact('fqdn', server.data.fqdn)}
          {fact('serial', server.data.serial)}
          {fact('kind', server.data.kind)}
          {fact('place', server.data.place)}
        </Box>
      )}
      {server.data && server.data.installed.total > 0 && (
        <Block title={t(`${K}detail.softwareCount`, { count: server.data.installed.total })}>
          <Box component="table" sx={tableSx}>
            <thead><tr><th>{t(`${K}detail.software`)}</th><th>{t(`${K}detail.version`)}</th><th>{t(`${K}detail.applied`)}</th></tr></thead>
            <tbody>
              {server.data.installed.items.map((item) => (
                <tr key={item.id}>
                  <td>{item.name}</td>
                  <td>{item.versions.join(', ')}</td>
                  <td>{item.target ? targetName(t, item.target) : t(`${K}detail.states.${item.state}`)}</td>
                </tr>
              ))}
            </tbody>
          </Box>
          <Pager page={page} limit={LIMIT} total={server.data.installed.total} onPage={setPage} />
        </Block>
      )}
      {software.data && (
        <>
          <Box sx={{ mb: 2.5 }}>
            {fact('publisher', software.data.publisher)}
            {fact('platforms', software.data.platforms.join(', '))}
          </Box>
          <Block title={t(`${K}detail.installations`)}>
            <Box component="table" sx={tableSx}>
              <thead><tr><th>{t(`${K}detail.server`)}</th><th>{t(`${K}detail.version`)}</th><th>{t(`${K}detail.applied`)}</th></tr></thead>
              <tbody>
                {software.data.installations.items.map((item, index) => (
                  <tr key={`${item.server.id}:${index}`}>
                    <td>{item.server.name}</td>
                    <td>{item.version}</td>
                    <td>{t(`${K}detail.${item.missing_since ? 'missing' : item.applied ? 'yes' : 'waiting'}`)}</td>
                  </tr>
                ))}
              </tbody>
            </Box>
            <Pager page={page} limit={LIMIT} total={software.data.installations.total} onPage={setPage} />
          </Block>
        </>
      )}
      {data && (
        <Block title={t(`${K}detail.history`)}>
          {data.history.length === 0 && <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t(`${K}detail.noHistory`)}</Typography>}
          {data.history.map((entry, index) => (
            <Box key={`${entry.at}:${index}`} sx={{ py: 0.75, fontSize: 13 }}>
              <div>{t(`${K}detail.change`, { before: said(entry.before), after: said(entry.after) })}</div>
              <Box sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>
                {[
                  formatShortDateTime(entry.at, locale),
                  entry.after?.decided_by === 'kad' ? t(`${K}kad.name`) : entry.by,
                  entry.after?.note,
                ].filter(Boolean).join(' · ')}
              </Box>
            </Box>
          ))}
        </Block>
      )}
    </KanapDialog>
  );
}
