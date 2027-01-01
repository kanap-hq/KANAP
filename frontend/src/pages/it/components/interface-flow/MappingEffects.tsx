import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { InterfaceBinding } from '../../../../api/endpoints/interfaces';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { editor, legName, type Flow, type Pair } from './flow';

export type MappingEffect = { instance_id: string | null; added: Pair[]; review: Pair[] };

/** What a mapping change adds to each output or takes from it: in the flow, then in each instance. */
export function MappingEffects({ effects, graph, bindings }: { effects: MappingEffect[]; graph: Flow; bindings: InterfaceBinding[] }) {
  const { t } = useTranslation('it');
  const name = (id: string) => legName(t, graph.legs.find(l => l.id === id));
  return <>{effects.map(effect => <Box key={effect.instance_id || '*'}>
    {effect.instance_id && <Box sx={{ fontWeight: 500 }}>{environmentLabel(t, bindings.find(b => b.interface_instance_id === effect.instance_id)?.environment || '')}</Box>}
    {(['added','review'] as const).map(k => effect[k].map(p =>
      <Box key={p.input_leg_id + p.output_leg_id}>{t(editor + (k === 'review' ? 'reviewInputs' : 'newInput'))} · {name(p.input_leg_id)} → {name(p.output_leg_id)}</Box>))}
  </Box>)}</>;
}
