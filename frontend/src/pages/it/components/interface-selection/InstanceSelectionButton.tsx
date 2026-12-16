import React, { useState } from 'react';
import { Button, Checkbox, FormControlLabel, IconButton, MenuItem, Popover, Select, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { PropertyRow } from '../../../../components/design/PropertyRow';
import { drawerMenuItemSx } from '../../../../theme/formSx';
import { APPLICATION_ENVIRONMENTS } from '../../../../utils/applicationEnvironments';
import { instanceSelectionCount, type InstanceSelection, type InstanceSelectionParam } from './instanceSelection';

const base = 'components.interfaceSelection';
const KNOWN = new Set<string>(APPLICATION_ENVIRONMENTS.map((env) => env.value));

/**
 * The "Instances" button of an interface read: a menu of four settings (attachment, a deployment used in an
 * environment, another environment than the attachment, a crossing between environments), the number in use on the
 * button, and a cross that clears them. The page keeps the selection (its address) and sends it to the server.
 */
export default function InstanceSelectionButton({ value, onChange }: {
  value: InstanceSelection;
  onChange: (next: InstanceSelection) => void;
}) {
  const { t } = useTranslation(['it']);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const count = instanceSelectionCount(value);
  const set = (name: InstanceSelectionParam, next: string | undefined) => onChange({ ...value, [name]: next || undefined });

  const environmentSelect = (name: 'environment' | 'used_environment', label: string, anyLabel: string) => (
    <PropertyRow label={label}>
      <Select
        variant="standard"
        fullWidth
        displayEmpty
        value={KNOWN.has(value[name] ?? '') ? value[name] : ''}
        onChange={(event) => set(name, String(event.target.value))}
        inputProps={{ 'aria-label': label }}
      >
        <MenuItem sx={drawerMenuItemSx} value="">{anyLabel}</MenuItem>
        {APPLICATION_ENVIRONMENTS.map((env) => (
          <MenuItem key={env.value} sx={drawerMenuItemSx} value={env.value}>{t(env.labelKey)}</MenuItem>
        ))}
      </Select>
    </PropertyRow>
  );

  const flag = (name: 'outside_interface_instance_environment' | 'cross_environment', label: string) => (
    <FormControlLabel
      sx={{ mx: 0 }}
      control={<Checkbox size="small" checked={!!value[name]} onChange={(_event, checked) => set(name, checked ? 'true' : undefined)} />}
      label={<Typography sx={{ fontSize: 13 }}>{label}</Typography>}
    />
  );

  return (
    <Stack direction="row" alignItems="center" spacing={0.5}>
      <Button variant="action" onClick={(event) => setAnchor(event.currentTarget)} aria-haspopup="dialog" aria-expanded={!!anchor}>
        {count ? t(`${base}.buttonCount`, { count }) : t(`${base}.button`)}
      </Button>
      {count > 0 && (
        <IconButton size="small" aria-label={t(`${base}.clear`)} onClick={() => onChange({})}>
          <CloseIcon sx={{ fontSize: 16 }} />
        </IconButton>
      )}
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      >
        <Stack role="dialog" aria-label={t(`${base}.button`)} sx={{ p: 2, width: 320 }}>
          {environmentSelect('environment', t(`${base}.environment`), t(`${base}.allEnvironments`))}
          {environmentSelect('used_environment', t(`${base}.usedEnvironment`), t(`${base}.anyEnvironment`))}
          {flag('outside_interface_instance_environment', t(`${base}.outside`))}
          {flag('cross_environment', t(`${base}.crossing`))}
        </Stack>
      </Popover>
    </Stack>
  );
}
