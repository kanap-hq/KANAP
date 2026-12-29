import React from 'react';
import { MenuItem, Select } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InventoryNewAsset, InventorySiteAnswer } from '../../../api/endpoints/inventory';
import { KanapDialog, PropertyRow } from '../../../components/design';
import LocationSelect from '../../../components/fields/LocationSelect';
import { drawerMenuItemSx } from '../../../theme/formSx';
import { APPLICATION_ENVIRONMENTS } from '../../../utils/applicationEnvironments';
import { K } from './inventoryText';
import { useServerKinds } from './NewServers';

/** What the record of a new server needs, asked only while the workspace has no location to propose. */
export default function NewServersDialog({ name, onSave, onClose }: {
  name: string;
  onSave: (asset: InventoryNewAsset) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('it');
  const kinds = useServerKinds();
  const [kind, setKind] = React.useState('');
  const [environment, setEnvironment] = React.useState('prod');
  const [location, setLocation] = React.useState<InventorySiteAnswer | null>(null);
  const label = (key: string) => ({ 'aria-label': t(`${K}create.${key}`) }) as React.HTMLAttributes<HTMLDivElement>;
  return (
    <KanapDialog
      open
      title={t(`${K}create.title`, { name })}
      onClose={onClose}
      onSave={() => { if (kind && location) onSave({ kind, environment, location_id: null, ...location }); }}
      saveLabel={t(`${K}create.save`)}
      saveDisabled={!kind || !location}
    >
      <PropertyRow label={t(`${K}create.kind`)} required>
        <Select variant="standard" fullWidth value={kinds.some((option) => option.code === kind) ? kind : ''} onChange={(event) => setKind(event.target.value)} SelectDisplayProps={label('kind')}>
          {kinds.map((option) => <MenuItem key={option.code} value={option.code} sx={drawerMenuItemSx}>{option.label}</MenuItem>)}
        </Select>
      </PropertyRow>
      <PropertyRow label={t(`${K}create.environment`)} required>
        <Select variant="standard" fullWidth value={environment} onChange={(event) => setEnvironment(event.target.value)} SelectDisplayProps={label('environment')}>
          {APPLICATION_ENVIRONMENTS.map((option) => <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>{t(option.labelKey)}</MenuItem>)}
        </Select>
      </PropertyRow>
      <PropertyRow label={t(`${K}create.location`)} required>
        <LocationSelect hideLabel required label={t(`${K}create.location`)} value={location && 'location_id' in location ? location.location_id : null} pending={location && 'new_location' in location ? location.new_location : undefined} onChange={(id) => setLocation(id ? { location_id: id } : null)} onNew={(site) => setLocation({ new_location: site })} />
      </PropertyRow>
    </KanapDialog>
  );
}
