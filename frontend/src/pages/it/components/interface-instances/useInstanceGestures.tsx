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
import AddInstanceDialog from './AddInstanceDialog';
import TreatmentDialog from './TreatmentDialog';
import { useTreatmentChange } from './useTreatmentChange';
import type { DiagramData, Stage } from './types';
import InstanceEditDialog from './InstanceEditDialog';
import { INTERFACE_LINKS_KEY } from './UsageLinks';
import type { InterfaceLegRow } from './types';
import { instanceLabel } from './labels';
import { instanceEnvironments } from './model';
import type { InstanceUsage, InterfaceInstanceRow } from './types';

/** The path refusals a binding written here may meet, in the screen's words. */
const PATH_BLOCKERS: Record<string, string> = {
  INTERFACE_INSTANCE_DUPLICATE_PATH: 'duplicatePath',
  INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE: 'companiesOutOfScope',
  INTERFACE_INSTANCE_DUPLICATE_BINDING: 'duplicateTransfer',
  INTERFACE_PATH_DUPLICATE_CELL: 'duplicateCell',
  INTERFACE_PATH_CONTRADICTS_STEP: 'contradictsStep',
  INTERFACE_PATH_WRONG_APPLICATION: 'wrongApplication',
  INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED: 'middlewareNotDeclared',
  INTERFACE_PATH_LEG_OUT_OF_ROUTE: 'legOutOfRoute',
  INTERFACE_PATH_FOREIGN_LEG: 'legOutOfRoute',
  INTERFACE_SHARING_CELL_MIDDLEWARE: 'cellMiddleware',
  INTERFACE_SHARING_CELL_APPLICATION: 'cellApplication',
  INTERFACE_SHARING_FORMAT: 'outputFormat',
  INTERFACE_JOB_RUNNER_MOVED: 'runnerMoved',
};
/** `among`: the legs a new transfer of the instance can take. */
type Cell = { instance: InterfaceInstanceRow; leg: InterfaceLegRow; usage: InstanceUsage | null; job?: InstanceUsage[]; among?: InterfaceLegRow[] };

/** The same cell in a newer read. Its transfers stay together in the window, even once they no longer share a job. */
function current(data: DiagramData, cell: Cell): Cell {
  const instance = data.instances.find((row) => row.id === cell.instance.id) ?? cell.instance;
  const same = (usage: InstanceUsage) => instance.usages.find((row) => row.id === usage.id) ?? usage;
  return { instance, leg: data.legs.find((leg) => leg.id === cell.leg.id) ?? cell.leg, usage: cell.usage && same(cell.usage), job: cell.job?.map(same) };
}

/**
 * The gestures on an interface instance: add one with its first binding, edit its environment, name and
 * companies, add a transfer to it, delete it; and on its cells: open the treatment of a binding.
 * Each goes through one change of the interface model, one write at a time. A window closes on its
 * write, except that of a binding, whose fields save themselves; `onApplied` reads again.
 */
export function useInstanceGestures(data: DiagramData | undefined, onApplied: (id?: string) => Promise<DiagramData | undefined>, canManage = true, onMapping?: (messageId: string) => void) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const [editing, setEditing] = React.useState<InterfaceInstanceRow | null>(null);
  const [cell, setCell] = React.useState<Cell | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [network, setNetwork] = React.useState(false);
  const queryClient = useQueryClient();
  const reread = React.useRef(onApplied);
  React.useEffect(() => { reread.current = onApplied; });
  const readAgain = React.useCallback((id?: string) => {
    // A binding or an instance removed takes its links: the cells' summaries are read again.
    void queryClient.invalidateQueries({ queryKey: INTERFACE_LINKS_KEY });
    return reread.current(id);
  }, [queryClient]);
  const done = (id?: string) => { setEditing(null); setCell(null); setAdding(false); void readAgain(id); };
  // The window of a binding saves its fields one after the other: it stays, on what the server now holds.
  const written = async () => {
    const next = await readAgain();
    if (next) setCell((was) => was && current(next, was));
  };
  const editor = useTreatmentChange(data, done, PATH_BLOCKERS, written);
  // Its own write may change what `stale` compares, before the cell follows.
  const writing = React.useRef(false);
  const write: typeof editor.write = async (change, sources) => {
    writing.current = true;
    try { return await editor.write(change, sources); }
    finally { writing.current = false; }
  };
  // The cell's binding gone, or no longer private or shared as shown, once read again: its window closes and says so.
  const notify = useNotify();
  const held = cell?.job ?? (cell?.usage ? [cell.usage] : []);
  const stored = new Map(data?.instances.flatMap((row) => row.usages).map((row) => [row.id, row]));
  const stale = !!data && !writing.current && held.some((row) => stored.get(row.id)?.shared_config_id !== row.shared_config_id);
  React.useEffect(() => {
    if (!stale) return;
    setCell(null);
    notify({ message: t(`${base}.changedMeanwhile`), tone: 'info' });
  }, [stale, notify, t]);

  const instances = data?.instances ?? [];
  const companies = data?.effective_companies ?? [];
  const ordered = [...(data?.legs ?? [])].sort((a, b) => a.order_index - b.order_index);

  const save = (next: InterfaceInstanceCommand) => editor.submit(next);

  const action = (label: string, name: string, icon: React.ReactNode, onClick: () => void) => (
    <TextTooltip asChild title={label}>
      <Button variant="action" sx={{ minWidth: 0, px: 0.75 }} aria-label={label + ' · ' + name} onClick={onClick}>{icon}</Button>
    </TextTooltip>
  );
  const renderActions = (row: InterfaceInstanceRow) => {
    const name = instanceLabel(t, row, instances);
    const among = ordered.filter((leg) => !row.excluded_leg_ids?.includes(leg.id));
    // The leg the instance lacks first, then another transfer of one it has.
    const next = among.find((leg) => !row.usages.some((usage) => usage.interface_leg_id === leg.id)) ?? among[0];
    return (
      <Stack direction="row" gap={0.5} flexShrink={0}>
        {next && action(t(`${base}.addTransfer`), name, <AddIcon sx={{ fontSize: 16 }} />, () => {
          setNetwork(false);
          setCell({ instance: row, leg: next, usage: null, among });
        })}
        {action(t('common:buttons.edit'), name, <EditIcon sx={{ fontSize: 16 }} />, () => setEditing(row))}
        <DeleteIconButton of={name} onClick={() => void editor.submit({ operation: 'delete_instance', interface_instance_id: row.id })} />
      </Stack>
    );
  };
  const openCell = (instance: InterfaceInstanceRow, leg: InterfaceLegRow, usage: InstanceUsage | null, links = false, job?: InstanceUsage[]) => {
    if (!usage && instance.excluded_leg_ids?.includes(leg.id)) {
      if (canManage) void editor.submit(
        { operation: 'update_instance', interface_instance_id: instance.id }, [], undefined, [{ leg_id: leg.id, excluded: false }],
      );
      return;
    }
    setNetwork(links);
    setCell({ instance, leg, usage, job });
  };
  /** Where the applications of the interface are deployed, and where the instance is. */
  const environments = (held: string) => {
    const offered = data ? instanceEnvironments(data).offered : [];
    return APPLICATION_ENVIRONMENTS.filter((e) => e.value === held || offered.some((o) => o.value === e.value))
      .map((e) => ({ id: e.value as string, name: t(e.labelKey) }));
  };
  const tabAction = ordered.length > 0 && <Button variant="action-primary" startIcon={<AddIcon />} onClick={() => setAdding(true)}>{t(`${base}.add`)}</Button>;

  const cellDialog = cell && data && (
    <TreatmentDialog data={data} onMapping={onMapping} cell={{ ...cell, leg: cell.leg as Stage, among: cell.among as Stage[] | undefined }} readOnly={!canManage}
      refresh={() => void readAgain()} saving={editor.saving} onSave={editor.submit} onWrite={write} onClose={() => setCell(null)} network={network} />
  );

  const dialogs = !canManage ? <>{cellDialog}</> : (
    <>
      {adding && data && (
        <AddInstanceDialog data={data} saving={editor.saving} onSave={editor.submit} onClose={() => setAdding(false)} />
      )}
      {cellDialog}
      {editing && (
        <InstanceEditDialog instance={editing} title={t(`${base}.editTitle`, { name: instanceLabel(t, editing, instances) })}
          environments={environments(editing.environment)} companies={companies} saving={editor.saving} onSave={save} onClose={() => setEditing(null)} />
      )}
      {editor.dialog}
    </>
  );

  return { renderActions, openCell, tabAction, dialogs };
}
