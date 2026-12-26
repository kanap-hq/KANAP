import React from 'react';
import { Alert, Box, Link, TextField } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { netboxApi } from '../../../api/endpoints/netbox';
import useDebouncedValue from '../../../hooks/useDebouncedValue';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import { K } from '../inventory/inventoryText';
import { Empty, toolbarSx } from '../inventory/reviewParts';
import { Pager, reviewTableSx } from '../inventory/ReviewTable';
import { AssetName } from './netboxRows';
import { useNoticeText } from './netboxText';

const LIMIT = 50;
const N = 'pages.netbox.';

/** The objects Netbox and the assets share: nothing to decide on them. */
export default function NetboxLinkedList() {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const notice = useNoticeText();
  const [typed, setTyped] = React.useState('');
  const q = useDebouncedValue(typed.trim(), 250);
  const [turned, setTurned] = React.useState({ q: '', page: 1 });
  // Another search starts at its first page, from its first request.
  const page = turned.q === q ? turned.page : 1;
  const list = useQuery({
    queryKey: ['netbox-records', 'linked', q, page],
    queryFn: () => netboxApi.listRecords({ state: 'linked', ...(q ? { q } : {}), page, limit: LIMIT }),
    placeholderData: keepPreviousData,
  });
  if (list.isError) return <Alert severity="error">{t(`${K}loadFailed`)}</Alert>;
  if (!list.data) return null;
  const { items, total } = list.data;
  return (
    <>
      {(total > 0 || typed) && (
        <Box sx={toolbarSx(false)}>
          <TextField
            variant="standard"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder={t(`${N}review.searchPlaceholder`)}
            inputProps={{ 'aria-label': t(`${K}search`) }}
            sx={{ width: 220 }}
          />
        </Box>
      )}
      {items.length === 0 ? <Empty>{t(q ? `${K}empty.noMatch` : `${N}review.noneLinked`)}</Empty> : (
        <Box sx={reviewTableSx}>
          <table aria-label={t(`${N}review.linked`, { count: total })}>
            <thead>
              <tr>{['netboxName', 'type', 'asset', 'message', 'lastSeen'].map((column) => <th key={column}>{t(`${N}records.columns.${column}`)}</th>)}</tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id} className="row">
                  <td><Link href={row.external_url} target="_blank" rel="noopener noreferrer" underline="hover" color="inherit">{row.external_name || t(`${N}records.unnamed`)}</Link></td>
                  <td>{row.asset?.kind_label || <span className="quiet">{t(`${N}objectType.${row.external_type}`)}</span>}</td>
                  <td>{row.asset && <AssetName asset={row.asset} />}</td>
                  <td className="why">{notice(row.message)}</td>
                  <td className="quiet">{row.last_seen_at ? formatShortDateTime(row.last_seen_at, locale) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Box sx={{ px: 1.25, py: total > LIMIT ? 0.75 : 0 }}><Pager page={page} limit={LIMIT} total={total} onPage={(next) => setTurned({ q, page: next })} /></Box>
        </Box>
      )}
    </>
  );
}
