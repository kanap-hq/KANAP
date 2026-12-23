import type { QueryClient } from '@tanstack/react-query';
import { applyChange, previewChange } from '../interface-flow/flow';
import { jobsOf } from './model';
import type { DiagramData, InstanceUsage, InterfaceInstanceRow } from './types';

/** Where one more job of the middleware goes: the places of the flow these outputs still have after their last job. */
export function jobPlaces(data: DiagramData, instance: InterfaceInstanceRow, outputs: InstanceUsage[]): string[] {
  const routes = outputs.map((o) => ({
    steps: (instance.deliveries ?? data.deliveries).find((d) => d.output_leg_id === o.interface_leg_id)?.step_leg_ids ?? [],
    held: jobsOf(instance, o.id).map((u) => u.interface_leg_id!),
  }));
  const after = ({ steps, held }: (typeof routes)[number], id: string) => steps.indexOf(id) > Math.max(-1, ...held.map((h) => steps.indexOf(h)));
  return routes[0].steps.filter((id) => routes.every((route) => after(route, id)));
}

/** The first of them, or the one a simple interface has from its creation, which nothing shows until a job takes it. */
export function freeJobPlace(data: DiagramData, instance: InterfaceInstanceRow, outputs: InstanceUsage[]): string | undefined {
  const [place] = jobPlaces(data, instance, outputs);
  if (place) return place;
  const historical = outputs.some((o) => (instance.deliveries ?? data.deliveries).find((d) => d.output_leg_id === o.interface_leg_id)?.historical);
  return historical && outputs.every((o) => !jobsOf(instance, o.id).length)
    ? data.legs.find((l) => l.leg_type === 'transform' && !data.deliveries.some((d) => d.step_leg_ids.includes(l.id)))?.id : undefined;
}

/** One more place in the flow for a job of this middleware, after those its outputs have. */
export async function addJobPlace(client: QueryClient, data: DiagramData, relay: { id: string; application_id: string }): Promise<string> {
  const command = {
    operation: 'edit_flow', interface_id: data.id, leg_id: null, leg_type: 'transform', flow_label: null,
    source_application_id: null, target_application_id: null, from_relay_id: relay.application_id, to_relay_id: relay.application_id,
    input_ids: [], output_ids: data.legs.filter((l) => l.leg_type === 'load' && l.source.includes(relay.id)).map((l) => l.id),
  };
  const { fingerprint } = await previewChange(command);
  const { data: written } = await applyChange(command, fingerprint);
  void client.invalidateQueries({ queryKey: ['interface-flow', data.id] });
  return written.leg_id as string;
}
