import React from 'react';
import { Button, Stack } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { InterfaceInstanceCommand } from '../../../../api/endpoints/interfaceChanges';
import { useNotify } from '../../../../components/notify/NotifyProvider';
import DeleteIconButton from '../../../../components/workspace/DeleteIconButton';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { APPLICATION_ENVIRONMENTS } from '../../../../utils/applicationEnvironments';
import { ColumnAdd } from '../interface-flow/InterfaceDiagram';
import AddDeploymentDialog from './AddDeploymentDialog';
import AddInstanceDialog from './AddInstanceDialog';
import JobDialog from './JobDialog';
import RelayDialog from './RelayDialog';
import TreatmentDialog from './TreatmentDialog';
import { useTreatmentChange } from './useTreatmentChange';
import type { DiagramData, Stage } from './types';
import InstanceEditDialog from './InstanceEditDialog';
import { INTERFACE_LINKS_KEY } from './UsageLinks';
import type { InterfaceLegRow } from './types';
import { instanceLabel } from './labels';
import { additions, form, instanceEnvironments, jobKey, jobsIn, jobsOf, type Side } from './model';
import type { InstanceUsage, InterfaceInstanceRow } from './types';

/** The path refusals a binding written here may meet, in the screen's words. */
export const PATH_BLOCKERS: Record<string, string> = {
  INTERFACE_INSTANCE_DUPLICATE_PATH: 'duplicatePath',
  INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE: 'companiesOutOfScope',
  INTERFACE_INSTANCE_DUPLICATE_BINDING: 'duplicateTransfer',
  INTERFACE_PATH_DUPLICATE_CELL: 'duplicateCell',
  INTERFACE_PATH_CONTRADICTS_STEP: 'contradictsStep',
  INTERFACE_PATH_WRONG_APPLICATION: 'wrongApplication',
  INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED: 'middlewareNotDeclared',
  INTERFACE_PATH_LEG_OUT_OF_ROUTE: 'legOutOfRoute',
  INTERFACE_PATH_FOREIGN_LEG: 'legOutOfRoute',
};
type Cell = { instance: InterfaceInstanceRow; leg: InterfaceLegRow; usage: InstanceUsage | null; job?: InstanceUsage[] };
/** The box of a middleware: the outputs it draws together. */
type Relay = { instance: InterfaceInstanceRow; outputs: InstanceUsage[] };

/** An instance and its usages in a newer read. */
function newer(data: DiagramData, was: InterfaceInstanceRow) {
  const instance = data.instances.find((row) => row.id === was.id) ?? was;
  return { instance, same: (usage: InstanceUsage) => instance.usages.find((row) => row.id === usage.id) ?? usage };
}
/** The same cell in a newer read. Its transfers stay together in the window, even once they no longer share a job. */
function current(data: DiagramData, cell: Cell): Cell {
  const { instance, same } = newer(data, cell.instance);
  return { instance, leg: data.legs.find((leg) => leg.id === cell.leg.id) ?? cell.leg, usage: cell.usage && same(cell.usage), job: cell.job?.map(same) };
}

/** The same box in a newer read, with the outputs that now run one of its jobs. */
function currentRelay(data: DiagramData, relay: Relay): Relay {
  const { instance, same } = newer(data, relay.instance);
  const outputs = relay.outputs.map(same);
  const steps = (output: InstanceUsage) => jobsOf(instance, output.id);
  const run = new Set(outputs.flatMap(steps));
  // Steps held apart in the flow are drawn together when their jobs are the same.
  const drawn = (output: InstanceUsage) => [output.source_deployment?.id, ...steps(output).map((step) => jobsIn(data, step).map(jobKey).join('\n\n'))].join('\n\n\n');
  const alike = new Set(outputs.filter((output) => steps(output).some((step) => step.job_ids?.length)).map(drawn));
  const joined = instance.usages.filter((usage) => !outputs.includes(usage) && (steps(usage).some((step) => run.has(step)) || alike.has(drawn(usage))));
  return { instance, outputs: [...outputs, ...joined] };
}

/**
 * The gestures on an interface instance: add one with its first binding, edit its environment, name and
 * companies, add a source or a destination to it, delete it; and on its cells: open the treatment of a binding.
 * Each goes through one change of the interface model, one write at a time. A window closes on its
 * write, except that of a binding, whose fields save themselves; `onApplied` reads again.
 */
export function useInstanceGestures(data: DiagramData | undefined, onApplied: (id?: string) => Promise<DiagramData | undefined>, canManage = true, onMapping?: (messageId: string) => void,
  /** The flow itself changed: a job of a middleware takes a place in it. */
  onFlow?: () => void) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const [editing, setEditing] = React.useState<InterfaceInstanceRow | null>(null);
  const [cell, setCell] = React.useState<Cell | null>(null);
  const [relay, setRelay] = React.useState<Relay | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [taking, setTaking] = React.useState<{ instance: InterfaceInstanceRow; side: Side } | null>(null);
  const [job, setJob] = React.useState<string>();
  const queryClient = useQueryClient();
  const reread = React.useRef(onApplied);
  React.useEffect(() => { reread.current = onApplied; });
  const readAgain = React.useCallback((id?: string) => {
    // A binding or an instance removed takes its links: the cells' summaries are read again.
    void queryClient.invalidateQueries({ queryKey: INTERFACE_LINKS_KEY });
    return reread.current(id);
  }, [queryClient]);
  const done = (id?: string) => { setEditing(null); setCell(null); setAdding(false); setTaking(null); void readAgain(id); };
  // The window of a binding saves its fields one after the other: it stays, on what the server now holds.
  const written = async () => {
    const next = await readAgain();
    if (!next) return;
    setCell((was) => was && current(next, was));
    setRelay((was) => was && currentRelay(next, was));
  };
  const editor = useTreatmentChange(data, done, PATH_BLOCKERS, written);
  // Its own write may change what `stale` compares, before the cell follows.
  const writing = React.useRef(false);
  const write: typeof editor.write = async (change, sources) => {
    writing.current = true;
    try { return await editor.write(change, sources); }
    finally { writing.current = false; }
  };
  // The cell's binding gone once read again: its window closes and says so.
  const notify = useNotify();
  const held = relay?.outputs ?? cell?.job ?? (cell?.usage ? [cell.usage] : []);
  const stored = new Set(data?.instances.flatMap((row) => row.usages).map((row) => row.id));
  const stale = !!data && !writing.current && held.some((row) => !stored.has(row.id));
  React.useEffect(() => {
    if (!stale) return;
    setCell(null);
    setRelay(null);
    setJob(undefined);
    notify({ message: t(`${base}.changedMeanwhile`), tone: 'info' });
  }, [stale, notify, t]);

  const instances = data?.instances ?? [];
  const companies = data?.effective_companies ?? [];

  const save = (next: InterfaceInstanceCommand) => editor.submit(next);

  const action = (label: string, name: string, icon: React.ReactNode, onClick: () => void) => (
    <TextTooltip asChild title={label}>
      <Button variant="action" sx={{ minWidth: 0, px: 0.75 }} aria-label={label + ' · ' + name} onClick={onClick}>{icon}</Button>
    </TextTooltip>
  );
  const renderActions = (row: InterfaceInstanceRow) => {
    const name = instanceLabel(t, row, instances);
    return (
      <Stack direction="row" gap={0.5} flexShrink={0}>
        {action(t('common:buttons.edit'), name, <EditIcon sx={{ fontSize: 16 }} />, () => setEditing(row))}
        <DeleteIconButton of={name} onClick={() => void editor.submit({ operation: 'delete_instance', interface_instance_id: row.id })} />
      </Stack>
    );
  };
  /** Next to the title of a column of the drawing, while a deployment of the instance's environment is still free there. */
  const renderAdd = (row: InterfaceInstanceRow, side: Side) => {
    if (!canManage || !data || !additions(data, row, side).some((o) => o.deployment.environment === row.environment)) return null;
    return <ColumnAdd label={t(form + (side === 'source' ? 'addSource' : 'addTarget'))} of={instanceLabel(t, row, instances)}
      onClick={() => setTaking({ instance: row, side })} />;
  };
  const openCell = (instance: InterfaceInstanceRow, leg: InterfaceLegRow, usage: InstanceUsage | null, job?: InstanceUsage[]) => {
    if (!usage && instance.excluded_leg_ids?.includes(leg.id)) {
      if (canManage) void editor.submit(
        { operation: 'update_instance', interface_instance_id: instance.id }, [], [{ leg_id: leg.id, excluded: false }],
      );
      return;
    }
    setCell({ instance, leg, usage, job });
  };
  /** Where the applications of the interface are deployed, and where the instance is. */
  const environments = (held: string) => {
    const offered = data ? instanceEnvironments(data).offered : [];
    return APPLICATION_ENVIRONMENTS.filter((e) => e.value === held || offered.some((o) => o.value === e.value))
      .map((e) => ({ id: e.value as string, name: t(e.labelKey) }));
  };
  const tabAction = !!data?.legs.length && <Button variant="action-primary" startIcon={<AddIcon />} onClick={() => setAdding(true)}>{t(`${base}.add`)}</Button>;

  const cellDialog = cell && data && (
    <TreatmentDialog key={cell.usage?.id ?? cell.leg.id} data={data} onMapping={onMapping} onOpen={setJob}
      cell={{ ...cell, leg: cell.leg as Stage }} readOnly={!canManage}
      refresh={() => void readAgain()} saving={editor.saving} onSave={editor.submit} onWrite={write} onClose={() => setCell(null)} />
  );

  const relayDialog = relay && data && (
    <RelayDialog key={relay.outputs[0].id} data={data} {...relay} readOnly={!canManage} onMapping={onMapping} onWrite={write} onFlow={onFlow}
      onClose={() => setRelay(null)} onOpen={setJob} refresh={() => void readAgain()} />
  );

  // Over the box it is opened from, which stays as it was. A job gone meanwhile closes its window.
  const opened = job && data?.jobs.find((one) => one.id === job);
  const jobDialog = data && opened && (
    <JobDialog key={opened.id} data={data} job={opened} readOnly={!canManage} onWrite={write} onClose={() => setJob(undefined)}
      onMapping={onMapping && ((id) => { setCell(null); setRelay(null); onMapping(id); })} />
  );

  const dialogs = !canManage ? <>{cellDialog}{relayDialog}{jobDialog}</> : (
    <>
      {adding && data && (
        <AddInstanceDialog data={data} saving={editor.saving} onSave={editor.submit} onClose={() => setAdding(false)} />
      )}
      {taking && data && (
        <AddDeploymentDialog key={taking.instance.id + taking.side} data={data} {...taking} saving={editor.saving} onSave={editor.submit} onClose={() => setTaking(null)} />
      )}
      {cellDialog}
      {relayDialog}
      {jobDialog}
      {editing && (
        <InstanceEditDialog instance={editing} title={t(`${base}.editTitle`, { name: instanceLabel(t, editing, instances) })}
          environments={environments(editing.environment)} companies={companies} group={data?.group_company_ids} saving={editor.saving} onSave={save} onClose={() => setEditing(null)} />
      )}
      {editor.dialog}
    </>
  );

  const openRelay = (instance: InterfaceInstanceRow, outputs: InstanceUsage[]) => setRelay({ instance, outputs });

  return { renderActions, renderAdd, openCell, openRelay, tabAction, dialogs };
}
