import React from 'react';
import { Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { KanapDialog, PropertyRow } from '../../../../components/design';
import { firstJob, NO_JOB } from './jobWrites';
import { deploymentText, instanceLabel, stepLabel } from './labels';
import { additions, binding, fedByAdded, form, ui, type Side } from './model';
import { Choice, JobFields, StatusField } from './TreatmentFields';
import type { DiagramData, InterfaceInstanceRow, Place, Submit } from './types';

/** Adds a source or a destination to an instance: its deployment, and the job that serves it. */
export default function AddDeploymentDialog({ data, instance, side, saving, onSave, onClose }: {
  data: DiagramData; instance: InterfaceInstanceRow; side: Side; saving: boolean; onSave: Submit; onClose: () => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const offers = additions(data, instance, side);
  const [chosen, choose] = React.useState(() => {
    const here = offers.filter((o) => o.deployment.environment === instance.environment);
    return here.length === 1 ? here[0].id : '';
  });
  const [status, setStatus] = React.useState('active');
  const [job, setJob] = React.useState(NO_JOB);
  const row = offers.find((o) => o.id === chosen);
  const peer = side === 'source' ? 'target' : 'source';
  const nameOf = (id: string) => {
    const d = data.deployments.find((d) => d.id === id);
    return d ? deploymentText(t, d.application_name, d) : '';
  };
  // Two flows to one application are told apart by their names.
  const name = (o: (typeof offers)[number]) =>
    [nameOf(o.deployment.id), offers.some((other) => other !== o && other.deployment.id === o.deployment.id) && stepLabel(o.leg)].filter(Boolean).join(' · ');
  const own = [...new Set(row?.bindings.flatMap((b) => [b.source_instance_id, b.target_instance_id]))]
    .map((id): Place => ({ kind: 'deployment', id, name: nameOf(id) }));
  const save = () => row && onSave({
    operation: 'create_bindings', interface_instance_id: instance.id,
    bindings: row.bindings.map((b) => ({
      ...b, status, ...firstJob(job),
    })),
  }, fedByAdded(instance, row.bindings));
  return (
    <KanapDialog open title={`${t(form + (side === 'source' ? 'addSource' : 'addTarget'))} · ${instanceLabel(t, instance, data.instances)}`}
      onClose={() => !saving && onClose()} onSave={save} saveLabel={t('common:buttons.add')} saveLoading={saving} saveDisabled={!row}>
      <Stack spacing={1.5}>
        <Choice label={t(form + side)} value={chosen} empty={t(ui + 'path.choose')}
          options={offers.map((o) => ({ id: o.id, name: name(o) }))}
          onChange={(next) => {
            choose(next);
            // A deployment the job no longer reads nor feeds does not run it. One chosen in the list runs where it runs.
            setJob((was) => (!was.id && data.deployments.some((d) => d.id === was.runner?.id) ? { ...was, runner: null } : was));
          }} />
        {/* One choice may serve several ends: they are named before it is added. */}
        {(row?.bindings.length ?? 0) > 1 && <PropertyRow label={t(`it:workspace.interface.exchange.${peer}Applications`)}>
          {[...new Set(row!.bindings.map((b) => nameOf(b[`${peer}_instance_id`])))].join(', ')}
        </PropertyRow>}
        <StatusField label={t(binding + 'status')} value={status} onChange={setStatus} />
        <JobFields name={job.name} value={job.runner} own={own} environment={instance.environment} onChange={(next) => setJob((was) => ({ ...was, id: undefined, ...next }))} />
      </Stack>
    </KanapDialog>
  );
}
