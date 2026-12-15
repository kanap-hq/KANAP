import { Box, Typography } from '@mui/material';
import type { InterfaceSharingChangePreview } from '../../../../api/endpoints/interfaceChanges';
import { useInterfaceInstances, useSharedLegUsages, useSharingWords, type InterfaceRef, type SharedLegUsages } from './sharedLegs';

export const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;
export const lineSx = { fontSize: 13 } as const;

export type ScopeGroup = { id: string; label: string; instances: string[] };

/** Interfaces by name, each with its instances. */
export function ScopeList({ groups, empty }: { groups: ScopeGroup[]; empty: string }) {
  if (!groups.length) return <Typography sx={lineSx}>{empty}</Typography>;
  return (
    <Box component="ul" sx={listSx}>
      {groups.map((group) => (
        <li key={group.id}>
          {group.label}
          {group.instances.length > 0 && (
            <Box component="ul" sx={{ ...listSx, color: 'kanap.text.secondary' }}>
              {group.instances.map((name, index) => <li key={`${group.id}-${index}`}>{name}</li>)}
            </Box>
          )}
        </li>
      ))}
    </Box>
  );
}

/** The usages of a definition, by interface; an interface whose leg uses it without any usage has no instance. */
export function usageGroups(words: ReturnType<typeof useSharingWords>, usages: SharedLegUsages | undefined): ScopeGroup[] {
  const groups = new Map<string, ScopeGroup>();
  const add = (item: InterfaceRef) => groups.get(item.id) ?? groups.set(item.id, { id: item.id, label: words.interfaceLabel(item), instances: [] }).get(item.id)!;
  const seen = new Set<string>();
  for (const usage of usages?.items ?? []) {
    const group = add(usage.interface);
    const key = usage.interface_instance_id ?? usage.interface_binding_id;
    if (seen.has(key)) continue;
    seen.add(key);
    group.instances.push(words.instanceLabel(usage.interface_instance_name, usage.environment));
  }
  for (const item of usages?.unbound_interfaces ?? []) add(item);
  return [...groups.values()];
}

type Props = {
  scope: InterfaceSharingChangePreview['scope'];
  /** The interface the gesture starts from. */
  current: InterfaceRef;
  /** The definition whose usages name the other interfaces and their instances. */
  sharedLegId: string | null;
  /** Only the interface the gesture starts from. */
  onlyCurrent?: boolean;
  empty: string;
  /** What the change does to one instance (its gaps), said after its name. */
  detail?: (interfaceInstanceId: string) => string | null;
};

/** The interfaces and instances of a preview's scope, named by the reads: never an identifier. */
export default function SharingScope({ scope, current, sharedLegId, onlyCurrent, empty, detail }: Props) {
  const words = useSharingWords();
  const own = useInterfaceInstances(current.id);
  const usages = useSharedLegUsages(sharedLegId);
  const interfaces = new Map<string, string>([[current.id, words.interfaceLabel(current)]]);
  const instances = new Map<string, string>();
  for (const row of own.data ?? []) instances.set(row.id, words.instanceLabel(row.name, row.environment));
  for (const usage of usages.data?.items ?? []) {
    interfaces.set(usage.interface.id, words.interfaceLabel(usage.interface));
    if (usage.interface_instance_id) instances.set(usage.interface_instance_id, words.instanceLabel(usage.interface_instance_name, usage.environment));
  }
  for (const item of usages.data?.unbound_interfaces ?? []) interfaces.set(item.id, words.interfaceLabel(item));
  const ids = onlyCurrent ? [current.id] : scope.interface_ids;
  const groups = ids.map((id) => ({
    id,
    label: interfaces.get(id) ?? words.text('anotherInterface'),
    instances: scope.interface_instances.filter((row) => row.interface_id === id)
      .map((row) => [instances.get(row.id) ?? words.instanceLabel(null, row.environment), detail?.(row.id)].filter(Boolean).join(' · ')),
  }));
  return <ScopeList groups={onlyCurrent && !groups[0].instances.length ? [] : groups} empty={empty} />;
}
