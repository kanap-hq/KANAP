import { Link } from '@mui/material';
import type { TFunction } from 'i18next';
import { Link as RouterLink } from 'react-router-dom';
import type { NetboxAssetRef, NetboxPlanRow, NetboxRecordRow } from '../../../api/endpoints/netbox';
import { catalogDiffLabel } from '../../../utils/catalogDiffLabel';
import { Tag } from '../inventory/importParts';
import { DIFF_FIELD_KEYS } from './netboxText';

const N = 'pages.netbox.';

export const nameOf = (t: TFunction, row: { external_name: string | null }) => row.external_name || t(`${N}records.unnamed`);
export const typeOf = (t: TFunction, row: NetboxPlanRow | NetboxRecordRow) => (
  (row.asset && 'kind_label' in row.asset && row.asset.kind_label) || t(`${N}objectType.${row.external_type}`)
);

export function AssetName({ asset }: { asset: NetboxAssetRef }) {
  return (
    <>
      <Link component={RouterLink} to={`/it/assets/${asset.asset_reference || asset.id}`} underline="hover" color="inherit">{asset.name}</Link>
      {asset.asset_reference && <Tag>{asset.asset_reference}</Tag>}
    </>
  );
}

/** "Serial number: OLD1 → NEW1", in the words of the screen. */
export function Diffs({ row, t }: { row: NetboxPlanRow; t: TFunction }) {
  const value = (field: string, raw: string | null) => catalogDiffLabel(field, raw, t) || t(`${N}preview.empty`);
  return (
    <>
      {row.diffs.map(({ field, before, after }) => (
        <div key={field}>
          {`${DIFF_FIELD_KEYS.includes(field) ? t(`${N}diffFields.${field}`) : field}: ${value(field, before)} → ${value(field, after)}`}
        </div>
      ))}
    </>
  );
}

/** What a new asset starts with, in one line: its name is on the row already. */
export function firstValues(t: TFunction, row: NetboxPlanRow): string {
  return row.diffs.filter(({ field, after }) => field !== 'name' && field !== 'hostname' && after)
    .map(({ field, after }) => catalogDiffLabel(field, after, t)).filter(Boolean).join(' · ');
}
