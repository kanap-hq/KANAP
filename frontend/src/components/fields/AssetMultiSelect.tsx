import React from 'react';
import { Box } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { FieldLabel } from '../design';
import MultiChoiceField from './MultiChoiceField';

type AssetOption = {
  id: string;
  name: string;
  asset_reference?: string | null;
  hostname?: string | null;
  environment?: string | null;
  kind?: string | null;
  provider?: string | null;
};

type AssetMultiSelectProps = {
  label?: string;
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  placeholder?: string;
  size?: 'small' | 'medium';
  hideLabel?: boolean;
  textFieldSx?: SxProps<Theme>;
};

function assetLabel(asset: AssetOption): string {
  return asset.name || asset.hostname || asset.id;
}

export default function AssetMultiSelect({
  label: labelProp,
  value,
  onChange,
  disabled,
  placeholder,
  size,
  hideLabel = false,
  textFieldSx,
}: AssetMultiSelectProps) {
  const { t } = useTranslation('common');
  const label = labelProp ?? t('nav:sidebar.it.assets');
  const naked = hideLabel || label === '';
  const ids = Array.isArray(value) ? value : [];

  const { data: assets = [], isLoading } = useQuery({
    queryKey: ['assets', 'multi-select'],
    queryFn: async () => {
      const res = await api.get<{ items: AssetOption[] }>('/assets', {
        params: { limit: 500, sort: 'name:ASC' },
      });
      return res.data.items || [];
    },
  });

  const missingIds = ids.filter((id) => !assets.some((asset) => asset.id === id));
  const { data: missingAssets = [], isLoading: isLoadingMissing } = useQuery({
    queryKey: ['assets', 'multi-select', 'missing', missingIds],
    enabled: missingIds.length > 0,
    queryFn: async () => {
      const results = await Promise.all(
        missingIds.map((id) => api.get<AssetOption>(`/assets/${id}`).then((res) => res.data).catch(() => null)),
      );
      return results.filter((item): item is AssetOption => !!item);
    },
  });

  const options = React.useMemo(() => {
    const merged = [...assets];
    for (const asset of missingAssets) {
      if (!merged.some((item) => item.id === asset.id)) merged.push(asset);
    }
    return merged.sort((a, b) => assetLabel(a).localeCompare(assetLabel(b), undefined, { sensitivity: 'base' }));
  }, [assets, missingAssets]);

  const selected = options.filter((option) => ids.includes(option.id));
  const loading = isLoading || isLoadingMissing;

  const control = (
    <MultiChoiceField<AssetOption>
      options={options}
      value={selected}
      onChange={(next) => onChange(Array.from(new Set(next.map((item) => item.id))))}
      getOptionLabel={assetLabel}
      getOptionKey={(option) => option.id}
      isOptionEqualToValue={(option, chosen) => option.id === chosen.id}
      size={size}
      disabled={disabled || loading}
      loading={loading}
      sx={textFieldSx}
      ariaLabel={label || undefined}
      placeholder={placeholder ?? (naked ? t('selects.notSet') : undefined)}
      noOptionsText={loading ? t('selects.loadingEllipsis') : t('selects.noServersFound')}
    />
  );

  if (naked || !label) return control;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '2px', width: '100%' }}>
      <FieldLabel>{label}</FieldLabel>
      {control}
    </Box>
  );
}
