import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { assetsApi } from '../../../api/endpoints/assets';
import type { InventoryAssetRef, InventoryServer } from '../../../api/endpoints/inventory';
import ChoiceDialog from './ChoiceDialog';
import { K, osText } from './inventoryText';

/** Which record a machine is: those that look like it, any server a search finds, or a new one. */
export default function ServerPicker({ row, onPick, onCreate, onClose }: {
  row: InventoryServer;
  onPick: (asset: InventoryAssetRef) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('it');
  const [q, setQ] = React.useState('');
  const found = useQuery({
    queryKey: ['inventory-asset-search', q],
    queryFn: async () => ((await assetsApi.list({ q, limit: 20, sort: 'name:ASC' })).items ?? []).filter((asset) => !asset.is_cluster),
    enabled: q.length >= 1,
    placeholderData: (previous) => previous,
  });
  return (
    <ChoiceDialog
      title={t(`${K}picker.serverTitle`, { name: row.name })}
      subtitle={osText(row.os) || undefined}
      searchLabel={t(`${K}picker.searchServer`)}
      onSearch={setQ}
      searching={found.isFetching}
      failed={found.isError && !found.isFetching}
      onClose={onClose}
      sections={[
        {
          key: 'proposals',
          label: t(`${K}picker.proposals`),
          choices: q ? [] : row.candidates.map((candidate) => ({
            key: candidate.id,
            label: candidate.name,
            detail: [
              candidate.reference,
              candidate.operating_system,
              candidate.same_serial === true && t(`${K}picker.sameSerial`),
              candidate.same_serial === false && t(`${K}picker.otherSerial`),
              candidate.same_fqdn === true && t(`${K}picker.sameFqdn`),
              candidate.same_fqdn === false && t(`${K}picker.otherFqdn`),
              candidate.same_name && t(`${K}picker.sameName`),
              candidate.retired && t(`${K}picker.retired`),
              candidate.taken && t(`${K}picker.taken`),
            ].filter(Boolean).join(' · '),
            onPick: () => onPick(candidate),
          })),
        },
        {
          key: 'results',
          label: t(`${K}picker.results`),
          choices: q ? (found.data ?? []).map((asset) => ({
            key: asset.id,
            label: asset.name,
            detail: [asset.asset_reference, asset.operating_system].filter(Boolean).join(' · '),
            onPick: () => onPick({ id: asset.id, reference: asset.asset_reference ?? null, name: asset.name }),
          })) : [],
        },
        { key: 'new', label: t(`${K}picker.new`), choices: [{ key: 'new', label: row.name, detail: t(`${K}proposal.newServer`), onPick: onCreate }] },
      ]}
    />
  );
}
