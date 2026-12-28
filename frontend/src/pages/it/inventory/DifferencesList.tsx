import React from 'react';
import { Alert, Box, Link, MenuItem, Select, Typography } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { inventoryApi, INVENTORY_DIFFERENCE_KINDS, type InventoryDifference } from '../../../api/endpoints/inventory';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortInstantDate } from '../../../lib/dateFormat';
import { drawerMenuItemSx } from '../../../theme/formSx';
import { isWithheld, K, targetName } from './inventoryText';
import { Pager, reviewTableSx } from './ReviewTable';
import { INVENTORY_KEY } from './useInventoryDecisions';

const LIMIT = 50;

function RecordName({ to, name, reference }: { to: string; name: string; reference: string | null }) {
  return (
    <>
      <Link component={RouterLink} to={to} underline="hover" color="inherit">{name}</Link>
      {reference && <div className="quiet">{reference}</div>}
    </>
  );
}

/** What the inventory and the records say differently. Apply changes none of it: the person settles it on the record. */
export default function DifferencesList({ source }: { /** One source alone. */ source?: string }) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const [kind, setKind] = React.useState('');
  const [page, setPage] = React.useState(1);
  const list = useQuery({
    queryKey: [...INVENTORY_KEY, 'differences', source ?? '', kind, page],
    queryFn: () => inventoryApi.differences({ ...(kind ? { kind } : {}), ...(source ? { source } : {}), page, limit: LIMIT }),
    placeholderData: keepPreviousData,
  });
  const subject = (row: InventoryDifference) => {
    if (row.technology) return <RecordName to={`/it/technologies/${row.technology.reference ?? row.technology.id}`} name={row.technology.name} reference={row.technology.reference} />;
    if (!row.application) return null;
    if (isWithheld(row.application)) return <span className="quiet">{targetName(t, row.application)}</span>;
    return <RecordName to={`/it/applications/${row.application.reference ?? row.application.id}`} name={row.application.name} reference={row.application.reference} />;
  };
  if (list.isError) return <Alert severity="error">{t(`${K}loadFailed`)}</Alert>;
  if (!list.data) return null;
  return (
    <>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, minHeight: 46 }}>
        <Select
          variant="standard"
          displayEmpty
          value={kind}
          onChange={(event) => { setKind(event.target.value); setPage(1); }}
          SelectDisplayProps={{ 'aria-label': t(`${K}differences.kindLabel`) } as React.HTMLAttributes<HTMLDivElement>}
          sx={{ width: 260 }}
        >
          <MenuItem value="" sx={drawerMenuItemSx}>{t(`${K}differences.all`)}</MenuItem>
          {INVENTORY_DIFFERENCE_KINDS.map((value) => <MenuItem key={value} value={value} sx={drawerMenuItemSx}>{t(`${K}differences.kinds.${value}`)}</MenuItem>)}
        </Select>
        <Box component="span" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${K}differences.hint`)}</Box>
      </Box>
      {list.data.items.length === 0 ? <Typography sx={{ py: 4, fontSize: 13, color: 'kanap.text.tertiary' }}>{t(`${K}differences.empty`)}</Typography> : (
        <Box sx={reviewTableSx}>
          <table aria-label={t(`${K}tabs.differences`, { count: list.data.total })}>
            <thead>
              <tr>{['kind', 'server', 'subject', 'recorded', 'read', 'since'].map((column) => <th key={column}>{t(`${K}differences.${column}`)}</th>)}</tr>
            </thead>
            <tbody>
              {list.data.items.map((row, index) => (
                <tr key={`${row.kind}:${row.server.id}:${index}`} className="row">
                  <td>
                    {t(`${K}differences.kinds.${row.kind}`, { defaultValue: row.kind })}
                    {row.in_netbox && <div className="quiet">{t(`${K}differences.stillInNetbox`)}</div>}
                  </td>
                  <td>{row.server.asset ? <RecordName to={`/it/assets/${row.server.asset.reference ?? row.server.asset.id}`} name={row.server.asset.name} reference={row.server.asset.reference} /> : row.server.name}</td>
                  <td>{subject(row)}</td>
                  <td className="mono">{row.recorded?.installed_version ?? row.recorded?.version}</td>
                  <td className="mono">{row.read?.version}</td>
                  <td className="quiet">{formatShortInstantDate(row.since, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Box sx={{ px: 1.25, py: list.data.total > LIMIT ? 0.75 : 0 }}><Pager page={page} limit={LIMIT} total={list.data.total} onPage={setPage} /></Box>
        </Box>
      )}
    </>
  );
}
