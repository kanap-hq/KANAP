import React from 'react';
import { MenuItem, Select } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InventoryNewAsset } from '../../../api/endpoints/inventory';
import { KanapDialog, PropertyRow } from '../../../components/design';
import LocationSelect from '../../../components/fields/LocationSelect';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import { useLocale } from '../../../i18n/useLocale';
import { drawerMenuItemSx } from '../../../theme/formSx';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../utils/catalogOffered';
import { K } from './inventoryText';

export const ENVIRONMENTS = [
  { value: 'prod', labelKey: 'enums.environment.prod' },
  { value: 'pre_prod', labelKey: 'enums.environment.preProd' },
  { value: 'qa', labelKey: 'enums.environment.qa' },
  { value: 'test', labelKey: 'enums.environment.test' },
  { value: 'dev', labelKey: 'enums.environment.dev' },
  { value: 'sandbox', labelKey: 'enums.environment.sandbox' },
] as const;

/** What a server record needs and an inventory does not say, asked once for all the servers chosen. */
export default function NewServersDialog({ names, initial, onSave, onClose }: {
  names: string[];
  /** The last answer given on this screen. */
  initial: InventoryNewAsset | null;
  onSave: (asset: InventoryNewAsset) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const { byField } = useItOpsEnumOptions();
  const kinds = offeredCatalogOptions(byField.serverKind)
    .map((option) => ({ code: option.code, label: catalogOptionLabel(option, t) }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
  const [kind, setKind] = React.useState(initial?.kind ?? '');
  const [environment, setEnvironment] = React.useState(initial?.environment ?? 'prod');
  const [location, setLocation] = React.useState<string | null>(initial?.location_id ?? null);
  const label = (key: string) => ({ 'aria-label': t(`${K}create.${key}`) }) as React.HTMLAttributes<HTMLDivElement>;
  return (
    <KanapDialog
      open
      title={t(`${K}create.title`, { count: names.length, name: names[0] })}
      onClose={onClose}
      onSave={() => { if (kind && location) onSave({ kind, environment, location_id: location }); }}
      saveLabel={t(`${K}create.save`)}
      saveDisabled={!kind || !location}
      saveAutoFocus={!!initial}
    >
      <PropertyRow label={t(`${K}create.kind`)} required>
        <Select variant="standard" fullWidth value={kinds.some((option) => option.code === kind) ? kind : ''} onChange={(event) => setKind(event.target.value)} SelectDisplayProps={label('kind')}>
          {kinds.map((option) => <MenuItem key={option.code} value={option.code} sx={drawerMenuItemSx}>{option.label}</MenuItem>)}
        </Select>
      </PropertyRow>
      <PropertyRow label={t(`${K}create.environment`)} required>
        <Select variant="standard" fullWidth value={environment} onChange={(event) => setEnvironment(event.target.value)} SelectDisplayProps={label('environment')}>
          {ENVIRONMENTS.map((option) => <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>{t(option.labelKey)}</MenuItem>)}
        </Select>
      </PropertyRow>
      <PropertyRow label={t(`${K}create.location`)} required>
        <LocationSelect hideLabel required label={t(`${K}create.location`)} value={location} onChange={setLocation} />
      </PropertyRow>
    </KanapDialog>
  );
}
