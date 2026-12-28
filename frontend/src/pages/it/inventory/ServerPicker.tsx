import React from 'react';
import { useQuery } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { assetsApi } from '../../../api/endpoints/assets';
import type { InventoryAssetRef, InventoryServer } from '../../../api/endpoints/inventory';
import ChoiceDialog from './ChoiceDialog';
import { K } from './inventoryText';

type Proposal = { asset: InventoryAssetRef; detail: string };

/** The records that look like a machine of the inventory, and what they have in common with it. */
export function serverProposals(t: TFunction, row: InventoryServer): Proposal[] {
  return row.candidates.map((candidate) => ({
    asset: candidate,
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
  }));
}

/** Which record a machine is: those that look like it, any a search finds, or a new one. */
export default function ServerPicker({ name, title, subtitle, searchLabel, proposals, clusters = false, newLabel, onPick, onCreate, onIgnore, onClose }: {
  name: string;
  title: string;
  subtitle?: string;
  searchLabel: string;
  proposals: Proposal[];
  /** The search finds the clusters too. */
  clusters?: boolean;
  newLabel: string;
  onPick: (asset: InventoryAssetRef) => void;
  /** Absent when a new record is what is proposed already. */
  onCreate?: () => void;
  /** Present where the row has no such answer beside it. */
  onIgnore?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('it');
  const [q, setQ] = React.useState('');
  const found = useQuery({
    queryKey: ['inventory-asset-search', q, clusters],
    queryFn: async () => ((await assetsApi.list({ q, limit: 20, sort: 'name:ASC' })).items ?? []).filter((asset) => clusters || !asset.is_cluster),
    enabled: q.length >= 1,
    placeholderData: (previous) => previous,
  });
  return (
    <ChoiceDialog
      title={title}
      subtitle={subtitle}
      searchLabel={searchLabel}
      onSearch={setQ}
      searching={found.isFetching}
      failed={found.isError && !found.isFetching}
      onClose={onClose}
      sections={[
        {
          key: 'proposals',
          label: t(`${K}picker.proposals`),
          choices: q ? [] : proposals.map(({ asset, detail }) => ({ key: asset.id, label: asset.name, detail, onPick: () => onPick(asset) })),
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
        { key: 'new', label: t(`${K}picker.new`), choices: onCreate ? [{ key: 'new', label: name, detail: newLabel, onPick: onCreate }] : [] },
        { key: 'ignore', label: t(`${K}picker.otherwise`), choices: onIgnore ? [{ key: 'ignore', label: t(`${K}actions.ignore`), detail: t(`${K}picker.ignoreHint`), onPick: onIgnore }] : [] },
      ]}
    />
  );
}
