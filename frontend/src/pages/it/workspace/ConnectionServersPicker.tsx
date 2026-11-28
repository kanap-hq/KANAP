import React from 'react';
import { useTranslation } from 'react-i18next';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import { ServerOptionLabel, serverOptionHint, type ServerOption } from '../../../components/fields/serverOptionRender';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import useAssetPickerOptions from './useAssetPickerOptions';

type Props = {
  value: ServerOption[];
  onChange: (next: ServerOption[]) => void;
  disabled?: boolean;
  placeholder?: string;
};

const optionLabel = (option: ServerOption) => (
  `${option.asset_reference ? `${option.asset_reference} · ` : ''}${option.name}`
);

/** The multi-server list of a connection: a search over the assets, with a mark on each cluster. */
export default function ConnectionServersPicker({ value, onChange, disabled = false, placeholder }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const { options, loading, setSearch } = useAssetPickerOptions({ enabled: !disabled });
  const enumLabels = useItOpsEnumOptions();

  // The chosen servers stay on screen while the search asks the server for other names.
  const shownOptions = React.useMemo(() => {
    const map = new Map(options.map((option) => [option.id, option]));
    value.forEach((option) => {
      if (!map.has(option.id)) map.set(option.id, option);
    });
    return Array.from(map.values());
  }, [options, value]);

  return (
    <MultiChoiceField<ServerOption>
      size="small"
      disabled={disabled}
      options={shownOptions}
      loading={loading}
      value={value}
      getOptionLabel={optionLabel}
      getOptionKey={(option) => option.id}
      isOptionEqualToValue={(option, current) => option.id === current.id}
      onChange={onChange}
      onInputChange={(_, next, reason) => {
        if (reason !== 'reset') setSearch(next);
      }}
      renderOption={(option) => (
        <ServerOptionLabel option={option} showReference noMembers={t('common:selects.noMembers')} />
      )}
      getOptionHint={(option) => serverOptionHint(option, (key) => t(key), enumLabels)}
      placeholder={placeholder}
    />
  );
}
