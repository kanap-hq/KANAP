import React from 'react';
import { Alert, Box, Button, MenuItem, Stack, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { offeredCatalogOptions, catalogOptionLabel } from '../../../../utils/catalogOffered';
import { getApiErrorMessage } from '../../../../utils/apiErrorMessage';
import { useEditorChanges } from '../interface-flow/useEditorChanges';
import { applyChange, editor, getFlow, legName, previewChange, type Flow, type FlowLeg } from '../interface-flow/flow';
import { drawerMenuItemSx } from '../../../../theme/formSx';

type Props = { interfaceId: string; outputId: string; onAdded: () => void };
const triggerLabel = 'it:workspace.interface.flow.triggerType';

/** Adds a job of the middleware before one output, for every instance: its trigger and its name. */
export default function AddProcessing({ interfaceId, outputId, onAdded }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const [open, show] = React.useState(false);
  const read = useInterfaceQuery({ queryKey: ['interface-flow', interfaceId], queryFn: () => getFlow(interfaceId), enabled: open });
  const output = read.data?.legs.find(l => l.id === outputId);
  const close = () => show(false);
  return <>
    <Button variant="action" disabled={open && read.isLoading} onClick={() => show(true)}>{t(editor + 'addProcessing')}</Button>
    {open && read.data && output && <AddDialog interfaceId={interfaceId} graph={read.data} output={output}
      onClose={close} onAdded={() => { close(); onAdded(); }} />}
    {open && !output && read.isError && <KanapDialog open title={t(editor + 'addProcessing')} onClose={close}
      showSave={false} onSave={() => undefined} cancelLabel={t('common:buttons.close')}>
      <Alert severity="error">{getApiErrorMessage(read.error, t, t('it:messages.loadInterfaceFailed'))}</Alert>
    </KanapDialog>}
  </>;
}

function AddDialog({ interfaceId, graph, output, onClose, onAdded }: {
  interfaceId: string; graph: Flow; output: FlowLeg; onClose: () => void; onAdded: () => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const { byField } = useItOpsEnumOptions();
  const [trigger, setTrigger] = React.useState('');
  const [job, setJob] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, fail] = React.useState('');
  useEditorChanges(!!trigger || !!job, busy);
  const save = async () => {
    setBusy(true);
    fail('');
    try {
      const relay = output.from_relay_id ?? output.middleware_application_id ?? (graph.middleware.length === 1 ? graph.middleware[0].id : null);
      const command = {
        operation: 'edit_flow', interface_id: interfaceId, leg_id: null, leg_type: 'transform', output_id: output.id,
        flow_label: null, source_application_id: null, target_application_id: null,
        from_relay_id: relay, to_relay_id: relay, input_ids: [], trigger_type: trigger, job_name: job,
      };
      const { fingerprint } = await previewChange(command);
      await applyChange(command, fingerprint);
      onAdded();
    } catch (e) {
      fail(getApiErrorMessage(e, t, t('it:messages.saveInterfaceFailed')));
      setBusy(false);
    }
  };
  return <KanapDialog open title={t(editor + 'addProcessing')} subtitle={t(editor + 'processingScope')}
    onSave={save} saveLoading={busy} closeDisabled={busy} onClose={onClose} saveDisabled={!trigger || !job.trim()}>
    <Stack spacing={1.5}>
      {error && <Alert severity="error">{error}</Alert>}
      <Box>{t(editor + 'output') + ' · ' + legName(t, output)}</Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(190px,100%),1fr))', gap: 1.5 }}>
        <PropertyRow label={t(triggerLabel)} required>
          <TextField select fullWidth variant="standard" value={trigger} disabled={busy}
            SelectProps={{ inputProps: { 'aria-label': t(triggerLabel) } }} onChange={e => setTrigger(e.target.value)}>
            {offeredCatalogOptions(byField.interfaceTriggerType, graph.legs.map(l => l.trigger_type)).map(o =>
              <MenuItem sx={drawerMenuItemSx} key={o.code} value={o.code}>{catalogOptionLabel(o, t)}</MenuItem>)}
          </TextField>
        </PropertyRow>
        <PropertyRow label={t(editor + 'suggestedJob')} required>
          <TextField variant="standard" fullWidth disabled={busy} value={job}
            inputProps={{ 'aria-label': t(editor + 'suggestedJob') }} onChange={e => setJob(e.target.value)} />
        </PropertyRow>
      </Box>
    </Stack>
  </KanapDialog>;
}
