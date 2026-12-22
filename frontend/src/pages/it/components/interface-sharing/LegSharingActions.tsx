import React from 'react';
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import type { InterfaceSharingChangePreview, InterfaceSharingCommand } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import InterfaceChangeDialog from '../../../../components/interface-changes/InterfaceChangeDialog';
import { useInterfaceChange } from '../../../../components/interface-changes/useInterfaceChange';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { drawerFieldValueSx, drawerMenuItemSx, drawerSelectSx } from '../../../../theme/formSx';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../../utils/catalogOffered';
import type { InterfaceDetail } from '../interface-workspace/types';
import SharingScope, { gateOnScope, lineSx, listSx, useScopeReads } from './SharingScope';
import { LEG_PROPERTIES, SHARED_LEGS_KEY, useSharingWords, type LegProperty, type SharingLeg } from './sharedLegs';

type Gesture = 'edit' | 'detach';
type Values = Record<'name' | LegProperty, string>;
type Words = ReturnType<typeof useSharingWords>;

const headSx = { fontSize: 13, fontWeight: 500, mb: 0.5 } as const;

/** "Field: before → after", once per field. */
function Differences({ words, rows }: { words: Words; rows: Array<{ field: string; before: string | null; after: string | null }> }) {
  const shown = rows.filter((row, index) => rows.findIndex((other) => other.field === row.field) === index);
  return (
    <Box component="ul" sx={listSx}>
      {shown.map((row) => (
        <li key={row.field}>
          {words.text('change', { field: words.fieldName(row.field), before: words.value(row.field, row.before), after: words.value(row.field, row.after) })}
        </li>
      ))}
    </Box>
  );
}

type Props = {
  /** The leg and the half-interface it uses. */
  leg: SharingLeg & { shared_leg_id: string };
  intf: InterfaceDetail;
  /** The interface is read again after a write. */
  onApplied: () => void;
};

/**
 * The gestures of a leg that uses a half-interface, for a person who may change it: edited for all or
 * made independent, each through its preview and confirmation.
 */
export default function LegSharingActions({ leg, intf, onApplied }: Props) {
  const words = useSharingWords();
  const { text, t } = words;
  const { byField } = useItOpsEnumOptions();
  const queryClient = useQueryClient();
  const [gesture, setGesture] = React.useState<Gesture | null>(null);
  const [form, setForm] = React.useState<Values | null>(null);
  const change = useInterfaceChange<InterfaceSharingCommand>(() => {
    void queryClient.invalidateQueries({ queryKey: [SHARED_LEGS_KEY] });
    onApplied();
  });
  // The scope an edit names: its confirmation waits for the reads that name it.
  const scopeReads = useScopeReads(intf.id, leg.shared_leg_id, gesture === 'edit');
  const start = (next: Gesture, command: InterfaceSharingCommand) => {
    setGesture(next);
    change.requestPreview(command);
  };

  const current = { id: intf.id, interface_reference: intf.interface_reference, name: intf.name };
  const stored: Values = {
    name: leg.shared_leg_name ?? '', trigger_type: leg.trigger_type ?? '', integration_pattern: leg.integration_pattern ?? '',
    data_format: leg.data_format ?? '', job_name: leg.job_name ?? '',
  };
  const edits = (values: Values) => {
    const patch: Partial<Record<'name' | LegProperty, string | null>> = {};
    for (const field of Object.keys(stored) as Array<keyof Values>) {
      if (values[field].trim() !== stored[field]) patch[field] = values[field].trim() || null;
    }
    return patch;
  };
  const submit = () => {
    if (!form) return;
    start('edit', { operation: 'update_shared_leg', shared_leg_id: leg.shared_leg_id, ...edits(form) });
    setForm(null);
  };
  const formReady = !!form?.name.trim() && Object.keys(edits(form)).length > 0;
  const setValue = (field: keyof Values, value: string) => setForm((prev) => prev && { ...prev, [field]: value });
  // The values a definition may take: those the catalog offers, and the one it holds.
  const offered = (catalog: NonNullable<(typeof LEG_PROPERTIES)[number]['catalog']>, held: string) =>
    offeredCatalogOptions(byField[catalog], held).map((option) => ({ value: option.code, label: catalogOptionLabel(option, t) }));

  const effects = (preview: InterfaceSharingChangePreview) => {
    if (gesture === 'edit') {
      const command = preview.command as Extract<InterfaceSharingCommand, { operation: 'update_shared_leg' }>;
      const rename = command.name ? [{ field: 'name', before: leg.shared_leg_name ?? null, after: command.name }] : [];
      return (
        <Stack spacing={1.5}>
          <Differences words={words} rows={[...rename, ...preview.differences.filter((row) => row.table === 'interface_legs')]} />
          <Box>
            <Typography sx={headSx}>{text('edit.scope')}</Typography>
            <SharingScope scope={preview.scope} current={current} sharedLegId={leg.shared_leg_id} empty={text('noUsage')} />
          </Box>
        </Stack>
      );
    }
    const others = preview.scope.interface_ids.some((id) => id !== intf.id);
    const bindings = preview.updates.filter((item) => item.table === 'interface_bindings').length;
    const links = preview.creates.filter((item) => item.table === 'interface_connection_links').length;
    return (
      <Stack spacing={0.5}>
        <Typography sx={lineSx}>{text('detach.keeps')}</Typography>
        <Typography sx={lineSx}>{text(others ? 'detach.stays' : 'detach.staysUnused', { name: leg.shared_leg_name })}</Typography>
        {bindings > 0 && <Typography sx={lineSx}>{text('detach.bindings', { count: bindings })}</Typography>}
        {links > 0 && <Typography sx={lineSx}>{text('detach.links', { count: links })}</Typography>}
      </Stack>
    );
  };

  return (
    <>
      <Button variant="action" onClick={() => setForm(stored)}>{text('actions.editForAll')}</Button>
      <Button variant="action" onClick={() => start('detach', { operation: 'detach_leg', interface_leg_id: leg.id })}>
        {text('actions.makeIndependent')}
      </Button>
      {form && (
        <KanapDialog
          open
          title={text('edit.title')}
          onClose={() => setForm(null)}
          onSave={submit}
          saveLabel={t('common:buttons.continue')}
          saveDisabled={!formReady}
        >
          <Stack spacing={1.5}>
            <PropertyRow label={text('name')} required>
              <TextField variant="standard" fullWidth value={form.name} onChange={(event) => setValue('name', event.target.value)} sx={drawerFieldValueSx} />
            </PropertyRow>
            {LEG_PROPERTIES.map(({ field, catalog }) => (
              <PropertyRow key={field} label={words.fieldName(field)}>
                {catalog ? (
                  <TextField select variant="standard" value={form[field]} onChange={(event) => setValue(field, event.target.value)} sx={drawerSelectSx}>
                    {offered(catalog, stored[field]).map((option) => <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>{option.label}</MenuItem>)}
                  </TextField>
                ) : (
                  <TextField variant="standard" fullWidth value={form[field]} onChange={(event) => setValue(field, event.target.value)} sx={drawerFieldValueSx} />
                )}
              </PropertyRow>
            ))}
          </Stack>
        </KanapDialog>
      )}
      {gesture && (
        <InterfaceChangeDialog
          change={gateOnScope(change, scopeReads.state)}
          title={text(`${gesture}.title`)}
          confirmLabel={text(`${gesture}.confirm`)}
          renderEffects={effects}
          renderBlocker={words.blocker}
        />
      )}
    </>
  );
}
