import React from 'react';
import { Alert, Box, Button, Checkbox, Link, MenuItem, Select, Typography } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { inventoryApi, INVENTORY_DIFFERENCE_KINDS, type InventoryDifference } from '../../../api/endpoints/inventory';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortInstantDate } from '../../../lib/dateFormat';
import { drawerMenuItemSx } from '../../../theme/formSx';
import ApplyDialog from './ApplyDialog';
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

/**
 * What the inventory and the records say differently. Apply changes none of it by itself: the person takes
 * the inventory's word for the rows they choose, and settles the others on the record.
 */
export default function DifferencesList({ source, onUpdated }: { /** One source alone. */ source?: string; onUpdated: () => void }) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const [kind, setKind] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  const [updating, setUpdating] = React.useState<string[] | null>(null);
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
  // Two rows of one software on one server are settled together.
  const offered = Array.from(new Set(list.data.items.flatMap(({ update }) => update ?? [])));
  const chosen = offered.filter((key) => selected.has(key));
  const select = (keys: readonly string[], on: boolean) => setSelected((before) => new Set(on ? [...before, ...keys] : Array.from(before).filter((key) => !keys.includes(key))));
  const turnTo = (next: number) => { setPage(next); setSelected(new Set()); };
  const what = (row: InventoryDifference) => [row.server.asset?.name ?? row.server.name, t(`${K}differences.kinds.${row.kind}`, { defaultValue: row.kind })].join(', ');
  return (
    <>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2, minHeight: 46 }}>
        <Select
          variant="standard"
          displayEmpty
          value={kind}
          onChange={(event) => { setKind(event.target.value); turnTo(1); }}
          SelectDisplayProps={{ 'aria-label': t(`${K}differences.kindLabel`) } as React.HTMLAttributes<HTMLDivElement>}
          sx={{ width: 260 }}
        >
          <MenuItem value="" sx={drawerMenuItemSx}>{t(`${K}differences.all`)}</MenuItem>
          {INVENTORY_DIFFERENCE_KINDS.map((value) => <MenuItem key={value} value={value} sx={drawerMenuItemSx}>{t(`${K}differences.kinds.${value}`)}</MenuItem>)}
        </Select>
        {chosen.length > 0 ? (
          <>
            <Box component="span" role="status" sx={{ fontSize: 13 }}>{t(`${K}selected`, { count: chosen.length })}</Box>
            <Button variant="action" size="small" onClick={() => setUpdating(chosen)}>{t(`${K}actions.update`)}</Button>
          </>
        ) : <Box component="span" sx={{ flex: '1 1 0', minWidth: 280, fontSize: 13, color: 'kanap.text.secondary' }}>{t(`${K}differences.hint`)}</Box>}
      </Box>
      {list.data.items.length === 0 ? <Typography sx={{ py: 4, fontSize: 13, color: 'kanap.text.tertiary' }}>{t(`${K}differences.empty`)}</Typography> : (
        <Box sx={reviewTableSx}>
          <table aria-label={t(`${K}tabs.differences`, { count: list.data.total })}>
            <thead>
              <tr>
                <Box component="th" sx={{ width: 36 }}>
                  {offered.length > 0 && (
                    <Checkbox
                      size="small"
                      checked={chosen.length === offered.length}
                      indeterminate={chosen.length > 0 && chosen.length < offered.length}
                      onChange={(event) => select(offered, event.target.checked)}
                      inputProps={{ 'aria-label': t(`${K}differences.selectAll`) }}
                      sx={{ p: 0, '& svg': { fontSize: 18 } }}
                    />
                  )}
                </Box>
                {['kind', 'server', 'subject', 'recorded', 'read', 'since'].map((column) => <th key={column}>{t(`${K}differences.${column}`)}</th>)}
                <Box component="th" sx={{ width: 128 }} />
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((row, index) => (
                <tr key={`${row.kind}:${row.server.id}:${index}`} className="row">
                  <td>
                    {row.update && (
                      <Checkbox
                        size="small"
                        checked={selected.has(row.update)}
                        onChange={(event) => select([row.update!], event.target.checked)}
                        inputProps={{ 'aria-label': t(`${K}actions.selectRow`, { name: what(row) }) }}
                        sx={{ p: 0, '& svg': { fontSize: 18 } }}
                      />
                    )}
                  </td>
                  <td>
                    {t(`${K}differences.kinds.${row.kind}`, { defaultValue: row.kind })}
                    {row.in_netbox && <div className="quiet">{t(`${K}differences.stillInNetbox`)}</div>}
                  </td>
                  <td>{row.server.asset ? <RecordName to={`/it/assets/${row.server.asset.reference ?? row.server.asset.id}`} name={row.server.asset.name} reference={row.server.asset.reference} /> : row.server.name}</td>
                  <td>{subject(row)}</td>
                  <td className="mono">{row.recorded?.installed_version ?? row.recorded?.version}</td>
                  <td className="mono">{row.read?.version}</td>
                  <td className="quiet">{formatShortInstantDate(row.since, locale)}</td>
                  <td className="r">
                    {row.update && <Button variant="action" size="small" aria-label={t(`${K}actions.updateRow`, { name: what(row) })} onClick={() => setUpdating([row.update!])}>{t(`${K}actions.update`)}</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Box sx={{ px: 1.25, py: list.data.total > LIMIT ? 0.75 : 0 }}><Pager page={page} limit={LIMIT} total={list.data.total} onPage={turnTo} /></Box>
        </Box>
      )}
      {updating && <ApplyDialog differences={updating} onClose={() => setUpdating(null)} onApplied={() => { setSelected(new Set()); onUpdated(); }} />}
    </>
  );
}
