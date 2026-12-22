import { Box, ListItemButton, Stack } from '@mui/material';
import ChevronRight from '@mui/icons-material/ChevronRight';
import { useTranslation } from 'react-i18next';
import { KanapDialog } from '../../../../components/design';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import MessagePanel from '../interface-flow/MessagePanel';
import { editor } from '../interface-flow/flow';
import { deploymentText, instanceTitle, stepLabel } from './labels';
import { form } from './model';
import { StatusText } from './InstanceSummary';
import AddProcessing from './AddProcessing';
import type { DiagramData, InstanceUsage, InterfaceInstanceRow, Stage } from './types';

type Props = {
  data: DiagramData;
  row: InterfaceInstanceRow;
  output: InstanceUsage;
  canManage: boolean;
  onClose: () => void;
  /** A job was added to every instance: the window closes on a new read. */
  onAdded: () => void;
  onMapping?: (messageId: string) => void;
  onOpen: (leg: Stage, usage: InstanceUsage | null) => void;
};

/** The selected delivery only. A deployment shared with another route does not join their inputs. */
export default function RelayDialog({ data, row, output, canManage, onClose, onAdded, onMapping, onOpen }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const { labelFor } = useItOpsEnumOptions();
  const branches = row.branches?.filter(b => b.output_binding_id === output.id) ?? [];
  const delivery = (row.deliveries ?? data.deliveries).find(d => d.output_leg_id === output.interface_leg_id);
  const items = (legId: string, ids: Array<string | null>) => {
    const leg = data.legs.find(l => l.id === legId);
    if (!leg) return null;
    const matches = row.usages.filter(u => u.interface_leg_id === leg.id);
    const selected = matches.filter(u => ids.includes(u.id));
    const ambiguous = !selected.length && !!matches.length;
    return (selected.length ? selected : [null]).map(u => {
      const transfer = !u || leg.leg_type !== 'transform' || u.source_deployment?.id !== u.target_deployment?.id;
      const side = leg.leg_type === 'extract' ? 'source' : 'target';
      const endpoint = u ? deploymentText(t, u[`${side}_application_name`], u[`${side}_deployment`])
        : leg[side === 'source' ? 'source_name' : 'target_name'];
      const title = [transfer && endpoint, stepLabel(leg) || (!transfer && legTypeLabel(t, leg.leg_type))].filter(Boolean).join(' · ');
      const detail = u ? [u.effective_job_name !== stepLabel(leg) && u.effective_job_name,
        transfer && u.data_format && (labelFor('interfaceFormat', u.data_format) || u.data_format)].filter(Boolean).join(' · ')
        : t(form + (ambiguous ? 'selectUpstream' : 'later'));
      const enabled = !!u || canManage;
      return <ListItemButton key={u?.id ?? leg.id} disabled={!enabled}
        onClick={() => ambiguous ? onOpen(data.legs.find(l => l.id === output.interface_leg_id)!, output) : onOpen(leg, u)}
        sx={{ px: 1, gap: 1, borderRadius: '6px' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box>{title || legTypeLabel(t, leg.leg_type)}</Box>
          {detail && <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{detail}</Box>}
        </Box>
        {u && <StatusText code={u.status} />}
        {enabled && <ChevronRight sx={{ fontSize: 16, color: 'kanap.text.tertiary' }} />}
      </ListItemButton>;
    });
  };
  const heading = (label: string) => <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{label}</Box>;
  const steps = delivery?.step_leg_ids ?? [];
  return (
    <KanapDialog open title={deploymentText(t, output.source_application_name, output.source_deployment)}
      subtitle={instanceTitle(t, row, data.instances) || undefined} onClose={onClose} onSave={() => undefined}
      showSave={false} cancelLabel={t('common:buttons.close')}>
      <Stack spacing={1.5} sx={{ fontSize: 13 }}>
        {!!delivery?.input_leg_ids.length && <Box>
          {heading(t(editor + 'inputs'))}
          {[...data.legs].sort((a, b) => a.order_index - b.order_index).filter(l => delivery.input_leg_ids.includes(l.id)).map(l => items(l.id, branches.filter(b => b.input_leg_id === l.id).map(b => b.input_binding_id)))}
        </Box>}
        {!!steps.length && <Box>
          {heading(t(form + 'processing'))}
          {steps.map((id, i) => items(id, branches.map(b => b.step_binding_ids[i])))}
        </Box>}
        {output.interface_leg_id && <Box>
          {heading(t(editor + 'output'))}
          {items(output.interface_leg_id, [output.id])}
        </Box>}
        {output.interface_leg_id && data.messages &&
          <MessagePanel catalog={data.messages} interfaceId={data.id} outputId={output.interface_leg_id} instanceId={row.id}
            canManage={canManage}
            onOpen={onMapping && (id => { onClose(); onMapping(id); })} />}
        {canManage && output.interface_leg_id && <Box>
          <AddProcessing interfaceId={data.id} outputId={output.interface_leg_id} onAdded={onAdded} />
        </Box>}
      </Stack>
    </KanapDialog>
  );
}
