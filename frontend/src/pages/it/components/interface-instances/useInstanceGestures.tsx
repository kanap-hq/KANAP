import React from 'react';
import { Button, Divider, Menu, MenuItem } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { InterfaceInstanceCommand } from '../../../../api/endpoints/interfaceChanges';
import { useNotify } from '../../../../components/notify/NotifyProvider';
import { APPLICATION_ENVIRONMENTS } from '../../../../utils/applicationEnvironments';
import { drawerMenuItemSx } from '../../../../theme/formSx';
import AddInstanceDialog from './AddInstanceDialog';
import TreatmentDialog from './TreatmentDialog';
import { useTreatmentChange } from './useTreatmentChange';
import type { DiagramData, Stage } from './types';
import InstanceEditDialog from './InstanceEditDialog';
import PickDialog from './PickDialog';
import { INTERFACE_LINKS_KEY } from './UsageLinks';
import type { InterfaceLegRow } from './types';
import { instanceLabel, legText } from './labels';
import type { InstanceUsage, InterfaceInstanceRow } from './types';

/** The path refusals a binding written here may meet, in the screen's words. */
const PATH_BLOCKERS: Record<string, string> = {
  INTERFACE_INSTANCE_DUPLICATE_PATH: 'duplicatePath',
  INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE: 'companiesOutOfScope',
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
type Cell = { instance: InterfaceInstanceRow; leg: InterfaceLegRow; usage: InstanceUsage | null; job?: InstanceUsage[] };

/** The same cell in a newer read. Its transfers stay together in the window, even once they no longer share a job. */
function current(data: DiagramData, cell: Cell): Cell {
  const instance = data.instances.find((row) => row.id === cell.instance.id) ?? cell.instance;
  const same = (usage: InstanceUsage) => instance.usages.find((row) => row.id === usage.id) ?? usage;
  return { instance, leg: data.legs.find((leg) => leg.id === cell.leg.id) ?? cell.leg, usage: cell.usage && same(cell.usage), job: cell.job?.map(same) };
}

/**
 * The gestures on an interface instance: add one with its first binding, edit its name and companies,
 * move it to another environment, delete it; and on its cells: open the treatment of a binding.
 * Each goes through one change of the interface model, one write at a time. A window closes on its
 * write, except that of a binding, whose fields save themselves; `onApplied` reads again.
 */
export function useInstanceGestures(data: DiagramData | undefined, onApplied: (id?: string) => Promise<DiagramData | undefined>, canManage = true, onMapping?: (messageId: string) => void) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  // The menu's instance outlives its anchor: the menu still reads it while it fades out.
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const [menuInstance, setMenuInstance] = React.useState<InterfaceInstanceRow | null>(null);
  const [editing, setEditing] = React.useState<InterfaceInstanceRow | null>(null);
  const [picking, setPicking] = React.useState<{ instance: InterfaceInstanceRow; what: 'leg' | 'environment' } | null>(null);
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
  const legs = new Map((data?.legs ?? []).map((leg) => [leg.id, leg]));
  const ordered = [...(data?.legs ?? [])].sort((a, b) => a.order_index - b.order_index);

  const preview = (next: InterfaceInstanceCommand) => { setAnchor(null); return editor.submit(next); };
  const save = (next: InterfaceInstanceCommand) => editor.submit(next);

  const renderActions = (row: InterfaceInstanceRow) => (
    <Button variant="action" sx={{ minWidth: 0, px: 0.75 }} aria-label={t(`${base}.actions`, { name: instanceLabel(t, row, instances) })}
      onClick={(event) => { setAnchor(event.currentTarget); setMenuInstance(row); }}>
      <MoreHorizIcon sx={{ fontSize: 16 }} />
    </Button>
  );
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
  // A leg takes several bindings in one instance.
  const addableLegs = (row: InterfaceInstanceRow) => ordered.filter((leg) => !row.excluded_leg_ids?.includes(leg.id));
  const tabAction = ordered.length > 0 && <Button variant="action-primary" startIcon={<AddIcon />} onClick={() => setAdding(true)}>{t(`${base}.add`)}</Button>;

  const cellDialog = cell && data && (
    <TreatmentDialog data={data} onMapping={onMapping} cell={{ ...cell, leg: cell.leg as Stage }} readOnly={!canManage}
      refresh={() => void readAgain()} saving={editor.saving} onSave={editor.submit} onWrite={write} onClose={() => setCell(null)} network={network} />
  );

  const dialogs = !canManage ? <>{cellDialog}</> : (
    <>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <MenuItem sx={drawerMenuItemSx} onClick={() => { setEditing(menuInstance); setAnchor(null); }}>{t('common:buttons.edit')}</MenuItem>
        {menuInstance && addableLegs(menuInstance).length > 0 && (
          <MenuItem sx={drawerMenuItemSx} onClick={() => { setPicking({ instance: menuInstance, what: 'leg' }); setAnchor(null); }}>{t(`${base}.addBindingAction`)}</MenuItem>
        )}
        <MenuItem sx={drawerMenuItemSx} onClick={() => { if (menuInstance) setPicking({ instance: menuInstance, what: 'environment' }); setAnchor(null); }}>{t(`${base}.changeEnvironment`)}</MenuItem>
        <Divider />
        <MenuItem sx={drawerMenuItemSx} onClick={() => menuInstance && preview({ operation: 'delete_instance', interface_instance_id: menuInstance.id })}>{t('common:buttons.delete')}</MenuItem>
      </Menu>
      {picking?.what === 'leg' && (
        <PickDialog title={t(`${base}.addBindingAction`)} subtitle={instanceLabel(t, picking.instance, instances)}
          items={addableLegs(picking.instance).map((leg) => ({ key: leg.id, label: legText(t, leg as Stage) }))}
          onPick={(id) => { const leg = legs.get(id); setPicking(null); if (leg) openCell(picking.instance, leg, null); }}
          onClose={() => setPicking(null)} />
      )}
      {picking?.what === 'environment' && (
        <PickDialog title={t(`${base}.moveTitle`, { name: instanceLabel(t, picking.instance, instances) })}
          items={APPLICATION_ENVIRONMENTS.filter((env) => env.value !== picking.instance.environment).map((env) => ({ key: env.value, label: t(env.labelKey) }))}
          onPick={(environment) => { const id = picking.instance.id; setPicking(null); preview({ operation: 'reclassify_instance', interface_instance_id: id, environment }); }}
          onClose={() => setPicking(null)} />
      )}
      {adding && data && (
        <AddInstanceDialog data={data} saving={editor.saving} onSave={editor.submit} onClose={() => setAdding(false)} />
      )}
      {cellDialog}
      {editing && (
        <InstanceEditDialog instance={editing} title={t(`${base}.editTitle`, { name: instanceLabel(t, editing, instances) })}
          companies={companies} saving={editor.saving} onSave={save} onClose={() => setEditing(null)} />
      )}
      {editor.dialog}
    </>
  );

  return { renderActions, openCell, tabAction, dialogs };
}
