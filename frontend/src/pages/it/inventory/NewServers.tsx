import React from 'react';
import { Box, MenuItem, Select } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InventoryNewAsset, InventoryServer } from '../../../api/endpoints/inventory';
import LocationSelect from '../../../components/fields/LocationSelect';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import { useLocale } from '../../../i18n/useLocale';
import { drawerMenuItemSx, rowFieldSx } from '../../../theme/formSx';
import { APPLICATION_ENVIRONMENTS } from '../../../utils/applicationEnvironments';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../utils/catalogOffered';
import { Arrow, RowActions } from './importParts';
import { K, osText } from './inventoryText';

/** The types a new server may have, in the order of their names. */
export function useServerKinds(): Array<{ code: string; label: string }> {
  const { t } = useTranslation('it');
  const locale = useLocale();
  const { byField } = useItOpsEnumOptions();
  return React.useMemo(() => offeredCatalogOptions(byField.serverKind)
    .map((option) => ({ code: option.code, label: catalogOptionLabel(option, t) }))
    .sort((a, b) => a.label.localeCompare(b.label, locale)), [byField.serverKind, locale, t]);
}

/** Whose site is not said by the source: the one shown is only proposed. */
const withoutPlace = (row: InventoryServer) => row.source === 'glpi' && !row.place && row.decided_by === 'rule';

type Fields = { [field in (typeof FIELDS)[number]]: string | null } & Pick<InventoryNewAsset, 'new_location'>;
const FIELDS = ['kind', 'environment', 'location_id'] as const;

const rowSx = {
  display: 'grid', alignItems: 'center', columnGap: 1.25, rowGap: 0.75, px: 1.75, py: 0.875, fontSize: 13, color: 'kanap.text.primary',
  borderBottom: '1px solid', borderColor: 'kanap.border.soft', '&:last-of-type': { borderBottom: 0 },
  gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1.25fr) 22px repeat(3, minmax(0, 1fr)) 116px' },
} as const;

/** The type, the environment and the site of a server, or of all of them: `null` where they differ. */
function Lists({ value, of, kinds, kindLabel, several, siteNote, onChange }: {
  value: Fields;
  /** Whose they are, for a reader of the screen. */
  of: string;
  kinds: ReadonlyArray<{ code: string; label: string }>;
  kindLabel: (code: string) => string;
  /** What is shown where the values differ. */
  several?: string;
  /** Under the site. */
  siteNote?: string;
  onChange: (patch: Partial<InventoryNewAsset>) => void;
}) {
  const { t } = useTranslation('it');
  const label = (key: string) => ({ 'aria-label': `${t(`${K}create.${key}`)}: ${of}` }) as React.HTMLAttributes<HTMLDivElement>;
  // A type no longer offered stays named on the server that has it.
  const listed = !value.kind || kinds.some(({ code }) => code === value.kind) ? kinds : [...kinds, { code: value.kind, label: kindLabel(value.kind) }];
  const differs = several ? <MenuItem value="" disabled sx={drawerMenuItemSx}>{several}</MenuItem> : null;
  return (
    <>
      <Select variant="standard" fullWidth displayEmpty value={value.kind ?? ''} onChange={(event) => onChange({ kind: event.target.value })} SelectDisplayProps={label('kind')} sx={rowFieldSx}>
        {differs}
        {listed.map(({ code, label: name }) => <MenuItem key={code} value={code} sx={drawerMenuItemSx}>{name}</MenuItem>)}
      </Select>
      <Select variant="standard" fullWidth displayEmpty value={value.environment ?? ''} onChange={(event) => onChange({ environment: event.target.value })} SelectDisplayProps={label('environment')} sx={rowFieldSx}>
        {differs}
        {APPLICATION_ENVIRONMENTS.map((option) => <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>{t(option.labelKey)}</MenuItem>)}
      </Select>
      <LocationSelect
        hideLabel
        textFieldSx={rowFieldSx}
        label={`${t(`${K}create.location`)}: ${of}`}
        value={value.location_id}
        placeholder={several}
        helperText={siteNote}
        pending={value.new_location}
        onNew={(site) => onChange({ location_id: null, new_location: site })}
        // A server always has a site: emptying the field changes nothing.
        onChange={(location) => { if (location) onChange({ location_id: location, new_location: undefined }); }}
      />
    </>
  );
}

/** The servers the button creates, with what a record needs and an inventory does not say, proposed and corrected here. */
export default function NewServers({ rows, total, assetOf, onChange, onOpen, onChoose, onIgnore }: {
  rows: readonly InventoryServer[];
  /** With those not on screen yet. */
  total: number;
  assetOf: (row: InventoryServer) => InventoryNewAsset;
  /** `null`: every server to create, on screen or not. */
  onChange: (row: InventoryServer | null, patch: Partial<InventoryNewAsset>) => void;
  onOpen: (row: InventoryServer) => void;
  onChoose: (row: InventoryServer) => void;
  onIgnore: (row: InventoryServer) => void;
}) {
  const { t } = useTranslation('it');
  const { labelFor } = useItOpsEnumOptions();
  const kinds = useServerKinds();
  const kindLabel = (code: string) => labelFor('serverKind', code);
  const assets = rows.map(assetOf);
  const known = rows.length >= total;
  // Said once when no server has a place.
  const nowhere = rows.length > 1 && known && rows.every(withoutPlace);
  const siteNote = t(`${K}create.noPlace`);
  const same = (field: (typeof FIELDS)[number]) => (known && assets.every((asset) => asset[field] === assets[0][field]) ? assets[0][field] : null);
  const shared: Fields = { kind: same('kind'), environment: same('environment'), location_id: same('location_id') };
  if (known && assets.every((asset) => asset.new_location?.name === assets[0].new_location?.name)) shared.new_location = assets[0]?.new_location;
  return (
    <>
      {total > 1 && (
        <Box sx={{ ...rowSx, bgcolor: 'kanap.bg.drawer' }}>
          <Box sx={{ color: 'kanap.text.secondary' }}>{t(`${K}review.forAll`)}</Box>
          <Arrow />
          <Lists value={shared} of={t(`${K}review.forAll`)} kinds={kinds} kindLabel={kindLabel} several={t(`${K}review.${known ? 'several' : 'choose'}`)} siteNote={nowhere ? siteNote : undefined} onChange={(patch) => onChange(null, patch)} />
          <span />
        </Box>
      )}
      {rows.map((row, index) => (
        <Box key={row.id} data-change={`servers:${row.id}`} sx={rowSx}>
          <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Box
              component="button"
              type="button"
              aria-label={t(`${K}actions.details`, { name: row.name })}
              onClick={() => onOpen(row)}
              sx={{ p: 0, border: 0, bgcolor: 'transparent', font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }}
            >
              {row.name}
            </Box>
            {osText(row.os) && <Box component="span" sx={{ ml: 0.75, fontFamily: MONO_FONT_FAMILY, fontSize: 12, color: 'kanap.text.secondary' }}>{osText(row.os)}</Box>}
          </Box>
          <Arrow />
          <Lists value={assets[index]} of={row.name} kinds={kinds} kindLabel={kindLabel} siteNote={!nowhere && withoutPlace(row) ? siteNote : undefined} onChange={(patch) => onChange(row, patch)} />
          <RowActions
            name={row.name}
            actions={[
              { key: 'choose', label: t(`${K}actions.edit`), onClick: () => onChoose(row) },
              { key: 'ignore', label: t(`${K}actions.ignore`), onClick: () => onIgnore(row) },
            ]}
          />
        </Box>
      ))}
    </>
  );
}
