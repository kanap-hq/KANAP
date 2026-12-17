import React from 'react';
import { Box, IconButton, Link, List, ListItemButton, ListItemText, Menu, MenuItem, Stack, TextField, Typography } from '@mui/material';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { useQueryClient } from '@tanstack/react-query';
import type { InterfaceSharingChangePreview, InterfaceSharingCommand } from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import InterfaceChangeDialog from '../../../../components/interface-changes/InterfaceChangeDialog';
import { useInterfaceChange } from '../../../../components/interface-changes/useInterfaceChange';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { drawerFieldValueSx, drawerMenuItemSx, drawerSelectSx } from '../../../../theme/formSx';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../../utils/catalogOffered';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import type { InterfaceDetail } from '../interface-workspace/types';
import SharingScope, { gateOnScope, lineSx, listSx, useScopeReads } from './SharingScope';
import {
  LEG_PROPERTIES, SHARED_LEGS_KEY, useSharedLegCandidates, useSharingWords,
  type CandidateFilters, type LegProperty, type SharedLeg, type SharingLeg,
} from './sharedLegs';

type Gesture = 'reuse' | 'share' | 'edit' | 'detach';
type Values = Record<'name' | LegProperty, string>;
type Words = ReturnType<typeof useSharingWords>;

const headSx = { fontSize: 13, fontWeight: 500, mb: 0.5 } as const;

/** The definitions a private leg could look for: its side, business application and each declared middleware; null when one is unknown. */
export function candidateFilters(leg: SharingLeg, intf: InterfaceDetail): CandidateFilters[] | null {
  if (leg.shared_leg_id || (leg.leg_type !== 'extract' && leg.leg_type !== 'load')) return null;
  const extract = leg.leg_type === 'extract';
  const business = extract ? intf.source_application_id : intf.target_application_id;
  const middlewares = intf.middleware_application_ids ?? [];
  if (!business || !middlewares.length) return null;
  return middlewares.map((id) => ({ side: extract ? 'source' : 'target', application_id: business, middleware_application_id: id }));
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

function ReuseSuggestion({ filters, named, onOpen }: { filters: CandidateFilters; named: boolean; onOpen: (filters: CandidateFilters) => void }) {
  const words = useSharingWords();
  const { data } = useSharedLegCandidates(filters);
  if (!data?.length) return null;
  const label = named ? words.text('reuse.suggestVia', { middleware: data[0].middleware_application.name }) : words.text('reuse.suggest');
  return (
    <Link component="button" type="button" underline="hover" onClick={() => onOpen(filters)} sx={{ display: 'block', fontSize: 12, fontWeight: 400, textAlign: 'left' }}>
      {label}
    </Link>
  );
}

/** The quiet offer of the definitions a private leg could use, one line per middleware that has some. */
export function ReuseSuggestions({ filters, onOpen }: { filters: CandidateFilters[]; onOpen: (filters: CandidateFilters) => void }) {
  return <>{filters.map((item) => <ReuseSuggestion key={item.middleware_application_id} filters={item} named={filters.length > 1} onOpen={onOpen} />)}</>;
}

/** The choice of a definition: nothing is chosen for the person, even with a single result. */
function ReuseChooser({ filters, onClose, onChoose }: { filters: CandidateFilters; onClose: () => void; onChoose: (definition: SharedLeg) => void }) {
  const words = useSharingWords();
  const { data = [] } = useSharedLegCandidates(filters);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const selected = data.find((item) => item.id === selectedId);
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
          <ListItemButton key={item.id} selected={selected?.id === item.id} onClick={() => setSelectedId(item.id)} sx={{ borderRadius: 1 }}>
            <ListItemText
              primary={item.name}
              secondary={[
                ...LEG_PROPERTIES.filter(({ field }) => item[field]).map(({ field }) => words.value(field, item[field])),
                words.text('interfaceCount', { count: item.leg_count }),
                words.text('instanceCount', { count: item.interface_instance_count }),
              ].join(' · ')}
            />
          </ListItemButton>
        ))}
      </List>
    </KanapDialog>
  );
}

type Props = {
  leg: SharingLeg;
  /** A saved interface: nothing is offered while it is being created. */
  intf: InterfaceDetail;
  /** The name of a middleware the interface declares. */
  middlewareName: (id: string) => string | undefined;
  /** The definitions to choose from, once the person asked to reuse one for this leg. */
  reuse: CandidateFilters | null;
  onReuseClose: () => void;
  /** The interface is read again after a write. */
  onApplied: () => void;
};

/**
 * The sharing gestures of one leg of a saved interface, in its row menu, for a person who may change
 * it: a shared leg is edited for all or made independent; a private extract or load whose application
 * and middleware are known is shared, or reuses a definition chosen from its suggestion. Each gesture
 * goes through its preview and confirmation.
 */
export default function LegSharingActions({ leg, intf, middlewareName, reuse, onReuseClose, onApplied }: Props) {
  const words = useSharingWords();
  const { text, t } = words;
  const { byField } = useItOpsEnumOptions();
  const queryClient = useQueryClient();
  const [menu, setMenu] = React.useState<HTMLElement | null>(null);
  const [gesture, setGesture] = React.useState<Gesture | null>(null);
  const [form, setForm] = React.useState<{ gesture: 'share' | 'edit'; values: Values } | null>(null);
  const change = useInterfaceChange<InterfaceSharingCommand>(() => {
    void queryClient.invalidateQueries({ queryKey: [SHARED_LEGS_KEY] });
    onApplied();
  });
  // The scope a reuse or an edit names: its confirmation waits for the reads that name it.
  const scopeReads = useScopeReads(intf.id, gesture === 'edit' ? leg.shared_leg_id ?? null : null, gesture === 'reuse' || gesture === 'edit');
  const start = (next: Gesture, command: InterfaceSharingCommand) => {
    setMenu(null);
    setGesture(next);
    change.requestPreview(command);
  };

  const extract = leg.leg_type === 'extract';
  const shareable = !!candidateFilters(leg, intf);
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
  // "<application> → <middleware> · <interface>" in the direction of the leg, when its middleware is known; else the server names it.
  const proposedName = () => {
    const middleware = middlewares.length === 1 ? middlewareName(middlewares[0]) : undefined;
    const application = (extract ? intf.source_application_name : intf.target_application_name) ?? '';
    if (!middleware) return '';
    return `${extract ? application : middleware} → ${extract ? middleware : application} · ${intf.name}`;
  };
  const submit = () => {
    if (!form) return;
    const name = form.values.name.trim();
    if (form.gesture === 'share') start('share', { operation: 'promote_leg', interface_leg_id: leg.id, ...(name ? { name } : {}) });
    else start('edit', { operation: 'update_shared_leg', shared_leg_id: leg.shared_leg_id!, ...edits(form.values) });
    setForm(null);
  };
  const formReady = form?.gesture === 'share' || (!!form?.values.name.trim() && Object.keys(edits(form.values)).length > 0);
  const setValue = (field: keyof Values, value: string) => setForm((prev) => prev && { ...prev, values: { ...prev.values, [field]: value } });
  // The values a definition may take: those the catalog offers, and the one it holds.
  const offered = (catalog: NonNullable<(typeof LEG_PROPERTIES)[number]['catalog']>, held: string) =>
    offeredCatalogOptions(byField[catalog], held).map((option) => ({ value: option.code, label: catalogOptionLabel(option, t) }));

  const effects = (preview: InterfaceSharingChangePreview) => {
    if (gesture === 'reuse') {
      const rows = preview.differences.filter((row) => row.table === 'interface_legs' && row.id === leg.id);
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
    if (gesture === 'share') {
      const { name } = preview.command as Extract<InterfaceSharingCommand, { operation: 'promote_leg' }>;
      return <Typography sx={lineSx}>{name ? text('share.nothingChanges', { name }) : text('share.nothingChangesProposed')}</Typography>;
    }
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

  const items = leg.shared_leg_id
    ? [
      { key: 'edit', label: text('actions.editForAll'), run: () => { setMenu(null); setForm({ gesture: 'edit', values: stored }); } },
      { key: 'detach', label: text('actions.makeIndependent'), run: () => start('detach', { operation: 'detach_leg', interface_leg_id: leg.id }) },
    ]
    : shareable ? [{ key: 'share', label: text('actions.share'), run: () => { setMenu(null); setForm({ gesture: 'share', values: { ...stored, name: proposedName() } }); } }] : [];
  return (
    <>
      {items.length > 0 && (
        <IconButton size="small" aria-label={text('menuLabel', { leg: legTypeLabel(t, leg.leg_type) })} onClick={(event) => setMenu(event.currentTarget)}>
          <MoreHorizIcon sx={{ fontSize: 18 }} />
        </IconButton>
      )}
      <Menu
        anchorEl={menu}
        open={!!menu}
        onClose={() => setMenu(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {items.map((item) => <MenuItem key={item.key} onClick={item.run} sx={drawerMenuItemSx}>{item.label}</MenuItem>)}
      </Menu>
      {reuse && (
        <ReuseChooser
          filters={reuse}
          onClose={onReuseClose}
          onChoose={(definition) => {
            onReuseClose();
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
          saveLabel={t('common:buttons.continue')}
          saveDisabled={!formReady}
        >
          <Stack spacing={1.5}>
            <PropertyRow label={text('name')} required={form.gesture === 'edit'}>
              <TextField variant="standard" fullWidth value={form.values.name} onChange={(event) => setValue('name', event.target.value)} sx={drawerFieldValueSx} />
            </PropertyRow>
            {form.gesture === 'edit' && LEG_PROPERTIES.map(({ field, catalog }) => (
              <PropertyRow key={field} label={words.fieldName(field)}>
                {catalog ? (
                  <TextField select variant="standard" value={form.values[field]} onChange={(event) => setValue(field, event.target.value)} sx={drawerSelectSx}>
                    {offered(catalog, stored[field]).map((option) => <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>{option.label}</MenuItem>)}
                  </TextField>
                ) : (
                  <TextField variant="standard" fullWidth value={form.values[field]} onChange={(event) => setValue(field, event.target.value)} sx={drawerFieldValueSx} />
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
