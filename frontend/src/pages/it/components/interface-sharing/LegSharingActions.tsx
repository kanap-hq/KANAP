import React from 'react';
import { Box, Link, List, ListItemButton, ListItemText, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import type { InterfaceSharingChangePreview, InterfaceSharingCommand } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import InterfaceChangeDialog from '../../../../components/interface-changes/InterfaceChangeDialog';
import { useInterfaceChange } from '../../../../components/interface-changes/useInterfaceChange';
import { drawerFieldValueSx, drawerMenuItemSx, drawerSelectSx } from '../../../../theme/formSx';
import type { InterfaceDetail } from '../interface-workspace/types';
import SharingScope, { lineSx, listSx } from './SharingScope';
import {
  LEG_PROPERTIES, SHARED_LEGS_KEY, useSharedLegCandidates, useSharingWords,
  type CandidateFilters, type LegProperty, type SharedLeg, type SharingLeg,
} from './sharedLegs';

type Option = { label: string; value: string };
type Props = {
  leg: SharingLeg;
  /** A saved interface: nothing is offered while it is being created. */
  intf: InterfaceDetail;
  /** The name of a middleware the interface declares. */
  middlewareName: (id: string) => string | undefined;
  /** The catalog options of the three listed properties, as the leg table offers them. */
  options: Record<Exclude<LegProperty, 'job_name'>, Option[]>;
  /** The interface is read again after a write. */
  onApplied: () => void;
};
type Gesture = 'reuse' | 'share' | 'edit' | 'detach';
type Values = Record<'name' | LegProperty, string>;
type Words = ReturnType<typeof useSharingWords>;

const headSx = { fontSize: 13, fontWeight: 500, mb: 0.5 } as const;
const actionSx = { fontSize: 12, textAlign: 'left' } as const;

function Action({ label, onClick }: { label: string; onClick: () => void }) {
  return <Link component="button" type="button" underline="hover" onClick={onClick} sx={actionSx}>{label}</Link>;
}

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

/** The quiet offer of the definitions a private leg could use, for one middleware: shown only when one exists. */
function ReuseSuggestion({ filters, named, onOpen }: { filters: CandidateFilters; named: boolean; onOpen: (filters: CandidateFilters) => void }) {
  const words = useSharingWords();
  const { data } = useSharedLegCandidates(filters);
  if (!data?.length) return null;
  const label = named ? words.text('reuse.suggestVia', { middleware: data[0].middleware_application.name }) : words.text('reuse.suggest');
  return <Action label={label} onClick={() => onOpen(filters)} />;
}

/** The choice of a definition: nothing is chosen for the person, even with a single result. */
function ReuseChooser({ filters, onClose, onChoose }: { filters: CandidateFilters; onClose: () => void; onChoose: (definition: SharedLeg) => void }) {
  const words = useSharingWords();
  const { data = [] } = useSharedLegCandidates(filters);
  const [selected, setSelected] = React.useState<SharedLeg | null>(null);
  return (
    <KanapDialog
      open
      title={words.text('reuse.title')}
      onClose={onClose}
      onSave={() => { if (selected) onChoose(selected); }}
      saveLabel={words.t('common:buttons.continue')}
      saveDisabled={!selected}
    >
      <List dense disablePadding>
        {data.map((item) => (
          <ListItemButton key={item.id} selected={selected?.id === item.id} onClick={() => setSelected(item)} sx={{ borderRadius: 1 }}>
            <ListItemText
              primary={item.name}
              secondary={[
                ...LEG_PROPERTIES.filter(({ field }) => item[field]).map(({ field }) => words.value(field, item[field])),
                words.text('interfaceCount', { count: item.interface_count }),
                words.text('instanceCount', { count: item.interface_instance_count }),
              ].join(' · ')}
            />
          </ListItemButton>
        ))}
      </List>
    </KanapDialog>
  );
}

/**
 * The sharing gestures of one leg of a saved interface, for a person who may change it: a shared leg
 * is edited for all or made independent; a private extract or load is shared, or reuses a definition
 * of its side, business application and middleware. Each gesture goes through its preview and confirmation.
 */
export default function LegSharingActions({ leg, intf, middlewareName, options, onApplied }: Props) {
  const words = useSharingWords();
  const { text } = words;
  const queryClient = useQueryClient();
  const [gesture, setGesture] = React.useState<Gesture | null>(null);
  const [form, setForm] = React.useState<{ gesture: 'share' | 'edit'; values: Values } | null>(null);
  const [choosing, setChoosing] = React.useState<CandidateFilters | null>(null);
  const [named, setNamed] = React.useState('');
  const change = useInterfaceChange<InterfaceSharingCommand>(() => {
    void queryClient.invalidateQueries({ queryKey: [SHARED_LEGS_KEY] });
    onApplied();
  });
  const start = (next: Gesture, command: InterfaceSharingCommand) => {
    setGesture(next);
    change.requestPreview(command);
  };

  const extract = leg.leg_type === 'extract';
  const business = extract ? intf.source_application_id : intf.target_application_id;
  const middlewares = intf.middleware_application_ids ?? [];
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
  // "<application> → <middleware> · <interface>" in the direction of the leg, when its middleware is known.
  const proposedName = () => {
    const middleware = middlewares.length === 1 ? middlewareName(middlewares[0]) : undefined;
    const application = (extract ? intf.source_application_name : intf.target_application_name) ?? '';
    if (!middleware) return '';
    return `${extract ? application : middleware} → ${extract ? middleware : application} · ${intf.name}`;
  };
  const submit = () => {
    if (!form) return;
    const name = form.values.name.trim();
    if (form.gesture === 'share') {
      setNamed(name);
      start('share', { operation: 'promote_leg', interface_leg_id: leg.id, name });
    } else {
      start('edit', { operation: 'update_shared_leg', shared_leg_id: leg.shared_leg_id!, ...edits(form.values) });
    }
    setForm(null);
  };
  const formReady = !!form?.values.name.trim() && (form.gesture === 'share' || Object.keys(edits(form.values)).length > 0);
  const setValue = (field: keyof Values, value: string) => setForm((prev) => prev && { ...prev, values: { ...prev.values, [field]: value } });

  const legDifferences = (preview: InterfaceSharingChangePreview) => preview.differences.filter((row) => row.table === 'interface_legs' && row.id === leg.id);
  const effects = (preview: InterfaceSharingChangePreview) => {
    if (gesture === 'reuse') {
      const rows = legDifferences(preview);
      return (
        <Stack spacing={1.5}>
          {rows.length
            ? <Box><Typography sx={lineSx}>{text('reuse.replaced')}</Typography><Differences words={words} rows={rows} /></Box>
            : <Typography sx={lineSx}>{text('reuse.sameValues')}</Typography>}
          <Box>
            <Typography sx={headSx}>{text('reuse.instances')}</Typography>
            <SharingScope scope={preview.scope} current={current} sharedLegId={null} onlyCurrent empty={text('reuse.noInstance')} />
          </Box>
        </Stack>
      );
    }
    if (gesture === 'share') return <Typography sx={lineSx}>{text('share.nothingChanges', { name: named })}</Typography>;
    if (gesture === 'edit') {
      const command = preview.command as Extract<InterfaceSharingCommand, { operation: 'update_shared_leg' }>;
      const rename = command.name ? [{ field: 'name', before: leg.shared_leg_name ?? null, after: command.name }] : [];
      return (
        <Stack spacing={1.5}>
          <Differences words={words} rows={[...rename, ...preview.differences.filter((row) => row.table === 'interface_legs')]} />
          <Box>
            <Typography sx={headSx}>{text('edit.scope')}</Typography>
            <SharingScope scope={preview.scope} current={current} sharedLegId={leg.shared_leg_id ?? null} empty={text('noUsage')} />
          </Box>
        </Stack>
      );
    }
    const bindings = preview.updates.filter((item) => item.table === 'interface_bindings').length;
    const links = preview.creates.filter((item) => item.table === 'interface_connection_links').length;
    return (
      <Stack spacing={0.5}>
        <Typography sx={lineSx}>{text('detach.keeps')}</Typography>
        <Typography sx={lineSx}>{text('detach.stays', { name: leg.shared_leg_name })}</Typography>
        {bindings > 0 && <Typography sx={lineSx}>{text('detach.bindings', { count: bindings })}</Typography>}
        {links > 0 && <Typography sx={lineSx}>{text('detach.links', { count: links })}</Typography>}
      </Stack>
    );
  };

  const shareable = !leg.shared_leg_id && (leg.leg_type === 'extract' || leg.leg_type === 'load');
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.5 }}>
      {leg.shared_leg_id && (
        <>
          <Action label={text('actions.editForAll')} onClick={() => setForm({ gesture: 'edit', values: stored })} />
          <Action label={text('actions.makeIndependent')} onClick={() => start('detach', { operation: 'detach_leg', interface_leg_id: leg.id })} />
        </>
      )}
      {shareable && <Action label={text('actions.share')} onClick={() => setForm({ gesture: 'share', values: { ...stored, name: proposedName() } })} />}
      {shareable && business && middlewares.map((id) => (
        <ReuseSuggestion
          key={id}
          filters={{ side: extract ? 'source' : 'target', application_id: business, middleware_application_id: id }}
          named={middlewares.length > 1}
          onOpen={setChoosing}
        />
      ))}
      {choosing && (
        <ReuseChooser
          filters={choosing}
          onClose={() => setChoosing(null)}
          onChoose={(definition) => {
            setChoosing(null);
            start('reuse', { operation: 'attach_leg', interface_leg_id: leg.id, shared_leg_id: definition.id });
          }}
        />
      )}
      {form && (
        <KanapDialog
          open
          title={text(form.gesture === 'share' ? 'share.title' : 'edit.title')}
          onClose={() => setForm(null)}
          onSave={submit}
          saveLabel={words.t('common:buttons.continue')}
          saveDisabled={!formReady}
        >
          <Stack spacing={1.5}>
            <PropertyRow label={text('name')} required>
              <TextField variant="standard" fullWidth value={form.values.name} onChange={(event) => setValue('name', event.target.value)} sx={drawerFieldValueSx} />
            </PropertyRow>
            {form.gesture === 'edit' && LEG_PROPERTIES.map(({ field }) => (
              <PropertyRow key={field} label={words.fieldName(field)}>
                {field === 'job_name' ? (
                  <TextField variant="standard" fullWidth value={form.values.job_name} onChange={(event) => setValue('job_name', event.target.value)} sx={drawerFieldValueSx} />
                ) : (
                  <TextField select variant="standard" value={form.values[field]} onChange={(event) => setValue(field, event.target.value)} sx={drawerSelectSx}>
                    {options[field].map((option) => <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>{option.label}</MenuItem>)}
                  </TextField>
                )}
              </PropertyRow>
            ))}
          </Stack>
        </KanapDialog>
      )}
      {gesture && (
        <InterfaceChangeDialog
          change={change}
          title={text(`${gesture}.title`)}
          confirmLabel={text(`${gesture}.confirm`)}
          renderEffects={effects}
          renderBlocker={words.blocker}
        />
      )}
    </Box>
  );
}
