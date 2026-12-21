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
export type MappingLink = { ruleId: string } | { outputId: string };
export type Flow = {
  complex_edits: boolean; rules?: { id: string; title: string; output_leg_id: string; mapping_set_id: string }[]; singlePath: boolean; middleware: Named[]; legs: FlowLeg[];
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

export function relayName(t: TFunction, graph: Flow, output: FlowLeg) {
  if (output.leg_type === 'direct') return t('it:enums.routeType.direct');
  const delivery = graph.deliveries.find(d => d.output_leg_id === output.id);
  const steps = delivery?.step_leg_ids.map(id => graph.legs.find(l => l.id === id)) ?? [];
  const path = [...new Set([...steps.flatMap(l => [l?.from_relay_id, l?.to_relay_id]), output.from_relay_id ?? output.middleware_application_id].filter(Boolean))];
  const names = path.map(id => graph.middleware.find(m => m.id === id)?.name).filter(Boolean);
  if (!names.length && graph.middleware.length === 1) names.push(graph.middleware[0].name);
  return names.length ? t(editor + 'via', { name: names.join(' → ') }) : t('it:enums.routeType.viaMiddleware');
}

export function outputMapping(t: TFunction, graph: Flow, outputId: string) {
  const rules = graph.rules?.filter(r => r.output_leg_id === outputId);
  if (!rules?.length) return null;
  const link: MappingLink = rules.length === 1 ? { ruleId: rules[0].id } : { outputId };
  const label = rules.length === 1 ? rules[0].title : t(editor + 'mappingCount', { count: rules.length });
  return { link, label };
}
