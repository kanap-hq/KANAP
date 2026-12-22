import type { TFunction } from 'i18next';
import api from '../../../../api';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import type { SharingLeg } from '../interface-sharing/sharedLegs';

export type Named = { id: string; name: string };
export type FlowLeg = SharingLeg & {
  source_application_id: string | null; target_application_id: string | null;
  source_name?: string; target_name?: string; flow_label: string | null;
  from_relay_id: string | null; to_relay_id: string | null; middleware_application_id?: string | null; reused?: boolean;
};
export type Delivery = {
  output_leg_id: string; input_leg_ids: string[]; step_leg_ids: string[];
  route: 'direct' | 'via_middleware';
};
export type Pair = { input_leg_id: string; output_leg_id: string };
export type MappingLink = { messageId: string };
export type Messages = {
  items: Array<{ id: string; name: string; revision_number: number; rule_count: number }>;
  links: Array<{ output_leg_id: string; interface_instance_id: string | null; mapping_set_id: string | null }>;
};
export type Flow = {
  messages?: Messages;
  middleware: Named[]; legs: FlowLeg[];
  deliveries: Delivery[]; contributions: Array<{ input_leg_id: string | null; output_leg_id: string; rule_ids?: string[]; evidence: string }>;
};
export const editor = 'it:workspace.interface.exchange.';
export const getFlow = async (id: string) => (await api.get<Flow>(`/interfaces/${id}/flow`)).data;
export const previewChange = async <T>(command: object) =>
  (await api.post<T & { fingerprint: string }>('/interfaces/changes/preview', { command })).data;
export const applyChange = (command: object, fingerprint: string) =>
  api.post('/interfaces/changes/apply', { command, fingerprint });

export function legName(t: TFunction, leg?: FlowLeg, side?: 'source' | 'target') {
  if (!leg) return t(editor + 'unknown');
  const app = side === 'source' ? leg.source_name : side === 'target' ? leg.target_name : leg.target_name || leg.source_name;
  return [app || legTypeLabel(t, leg.leg_type), leg.flow_label || (leg.leg_type === 'transform' && leg.job_name)].filter(Boolean).join(' · ');
}

export const transferName = (t: TFunction, leg: FlowLeg) =>
  [`${leg.source_name || t(editor + 'unknown')} → ${leg.target_name || t(editor + 'unknown')}`, leg.flow_label].filter(Boolean).join(' · ');

export const exchangeName = (t: TFunction, leg?: FlowLeg) => leg?.leg_type === 'direct' ? transferName(t, leg) : legName(t, leg);

export function relayName(t: TFunction, graph: Flow, output: FlowLeg) {
  if (output.leg_type === 'direct') return t('it:enums.routeType.direct');
  const delivery = graph.deliveries.find(d => d.output_leg_id === output.id);
  const steps = delivery?.step_leg_ids.map(id => graph.legs.find(l => l.id === id)) ?? [];
  const path = [...new Set([...steps.flatMap(l => [l?.from_relay_id, l?.to_relay_id]), output.from_relay_id ?? output.middleware_application_id].filter(Boolean))];
  const names = path.map(id => graph.middleware.find(m => m.id === id)?.name).filter(Boolean);
  if (!names.length && graph.middleware.length === 1) names.push(graph.middleware[0].name);
  return names.length ? t(editor + 'via', { name: names.join(' → ') }) : t('it:enums.routeType.viaMiddleware');
}

export function messageSelection(catalog: Messages, outputId: string, instanceId: string | null = null) {
  const links = catalog.links.filter(l => l.output_leg_id === outputId);
  // A local row with no message records an explicitly empty list.
  const inherited = !!instanceId && !links.some(l => l.interface_instance_id === instanceId);
  const ids = new Set(links.filter(l => l.interface_instance_id === (inherited ? null : instanceId)).map(l => l.mapping_set_id));
  return { selected: catalog.items.filter(m => ids.has(m.id)), available: catalog.items.filter(m => !ids.has(m.id)), inherited };
}

/** Several outputs share a box: one name stands for them only when they all carry that single message. */
export function messageSummary(t: TFunction, catalog: Messages | undefined, outputs: string | string[], instance?: string) {
  if (!catalog) return;
  const sets = [outputs].flat().map(id => messageSelection(catalog, id, instance).selected);
  const all = new Set(sets.flat());
  return all.size > 1 || sets.some(s => s.length !== all.size) ? t(editor + 'messageCount', { count: all.size }) : sets[0]?.[0]?.name;
}
