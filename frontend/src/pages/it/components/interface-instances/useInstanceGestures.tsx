import React from 'react';
import { Box, Button, Divider, IconButton, Menu, MenuItem, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { EnvironmentGap, InterfaceChangeBlocker, InterfaceInstanceChangePreview, InterfaceInstanceCommand } from '../../../../api/endpoints/interfaceChanges';
import InterfaceChangeDialog from '../../../../components/interface-changes/InterfaceChangeDialog';
import { useInterfaceChange } from '../../../../components/interface-changes/useInterfaceChange';
import { useNotify } from '../../../../components/notify/NotifyProvider';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { APPLICATION_ENVIRONMENTS, environmentLabel } from '../../../../utils/applicationEnvironments';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { drawerMenuItemSx } from '../../../../theme/formSx';
import { getRoleLabel } from '../../../../utils/interfaceBindingLabels';
import AddInstanceDialog from './AddInstanceDialog';
import TreatmentDialog from './TreatmentDialog';
import { useTreatmentChange } from './useTreatmentChange';
import type { DiagramData, Stage } from './types';
import BindingDialog from './BindingDialog';
import CompanyInstanceDialog from './CompanyInstanceDialog';
import { LEG_CHOICES_KEY } from './DeploymentPairFields';
import InstanceEditDialog from './InstanceEditDialog';
import PickDialog from './PickDialog';
import { useSharedConfigGestures } from './SharedConfigGestures';
import { INTERFACE_LINKS_KEY } from './UsageLinks';
import type { InterfaceLegRow } from './types';
import { deploymentText, gapKeys, instanceLabel, restrictionText, stepLabel, usageText } from './labels';
import type { BindingEnds, InstanceUsage, InterfaceInstanceRow } from './types';

const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;
const textSx = { fontSize: 13 } as const;
const iconSx = { p: 0.25 } as const;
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
/** Refusals of what was removed or moved meanwhile: the window says so and the interface is read again. */
const GONE = ['INTERFACE_BINDING_NOT_FOUND', 'INTERFACE_INSTANCE_NOT_FOUND', 'INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND'];
type Cell = { instance: InterfaceInstanceRow; leg: InterfaceLegRow; usage: InstanceUsage | null };

/**
 * The gestures on an interface instance: add one with its first binding, add one for a company from an
 * existing one, edit its name and companies, move it to another environment, delete it; and
 * on its cells: add, edit or remove a binding.
 * Each goes through one change of the interface model, one write at a time; the window names what its
 * preview gives by ids, from the interface's read. A window closes on its write; `onApplied` reads again.
 */
export function useInstanceGestures(data: DiagramData | undefined, onApplied: (id?: string) => void, canManage = true, onMapping?: (messageId: string) => void) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const { labelFor } = useItOpsEnumOptions();
  // The menu's instance outlives its anchor: the menu still reads it while it fades out.
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const [menuInstance, setMenuInstance] = React.useState<InterfaceInstanceRow | null>(null);
  const [editing, setEditing] = React.useState<InterfaceInstanceRow | null>(null);
  const [picking, setPicking] = React.useState<{ instance: InterfaceInstanceRow; what: 'leg' | 'environment' } | null>(null);
  const [cellAnchor, setCellAnchor] = React.useState<HTMLElement | null>(null);
  const [menuCell, setMenuCell] = React.useState<Cell | null>(null);
  const [cell, setCell] = React.useState<Cell | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [network, setNetwork] = React.useState(false);
  const [forCompany, setForCompany] = React.useState<InterfaceInstanceRow | null>(null);
  const [command, setCommand] = React.useState<InterfaceInstanceCommand | null>(null);
  // The ends the last write named, as the person chose them: a refusal names them.
  const [sentEnds, setSentEnds] = React.useState<BindingEnds | null>(null);
  const queryClient = useQueryClient();
  const reread = React.useRef(onApplied);
  React.useEffect(() => { reread.current = onApplied; });
  const interfaceId = data?.id;
  const readAgain = React.useCallback((id?: string) => {
    // The deployments a cell may name follow from its instance's other bindings: read them again too.
    void queryClient.invalidateQueries({ queryKey: [LEG_CHOICES_KEY, interfaceId] });
    // A binding or an instance removed takes its links: the cells' summaries are read again.
    void queryClient.invalidateQueries({ queryKey: INTERFACE_LINKS_KEY });
    reread.current(id);
  }, [queryClient, interfaceId]);
  const done = (id?: string) => { setEditing(null); setCell(null); setAdding(false); setForCompany(null); readAgain(id); };
  const editor = useTreatmentChange(data, done, PATH_BLOCKERS);
  const complex = !!data?.complex_edits;
  const change = useInterfaceChange<InterfaceInstanceCommand>(result => done(adding ? result?.id : undefined));
  const gone = !!change.errorCode && GONE.includes(change.errorCode);
  React.useEffect(() => { if (gone) readAgain(); }, [gone, readAgain]);
  // The cell's binding gone, or no longer private or shared as shown, once read again: its window closes and says so.
  const notify = useNotify();
  const cellUsage = cell?.usage;
  const current = cellUsage && data ? data.instances.flatMap((row) => row.usages).find((row) => row.id === cellUsage.id) : undefined;
  const stale = !!cellUsage && !!data && (!current || current.shared_config_id !== cellUsage.shared_config_id);
  React.useEffect(() => {
    if (!stale) return;
    setCell(null);
    notify({ message: t(`${base}.changedMeanwhile`), tone: 'info' });
  }, [stale, notify, t]);
  // The shared configuration of a cell: its own change, the cell's view closed once the cell changed.
  const sharing = useSharedConfigGestures(data, PATH_BLOCKERS, (closeCell) => { if (closeCell) setCell(null); readAgain(); });
  // A new instance on legs another instance of its environment holds: one refusal names them all.
  const takenNew = change.blockers.filter((row) => row.code === 'INTERFACE_BINDING_TAKEN' && String(row.params.binding ?? '').startsWith('new:'));
  const shownBlockers = takenNew.length > 1 ? change.blockers.filter((row) => !takenNew.includes(row) || row === takenNew[0]) : change.blockers;
  const shownChange = { ...change, blockers: shownBlockers, error: gone ? t(`${base}.changedMeanwhile`)
    : change.errorCode === 'INTERFACE_COMMAND_INVALID' ? t('components.interfaceChanges.failed') : change.error };

  const instances = data?.instances ?? [];
  const companies = data?.effective_companies ?? [];
  const usages = instances.flatMap((row) => row.usages);
  const legs = new Map((data?.legs ?? []).map((leg) => [leg.id, leg]));
  const ordered = [...(data?.legs ?? [])].sort((a, b) => a.order_index - b.order_index);
  // A binding command names its instance through its binding.
  const instanceId = !command ? undefined : 'interface_instance_id' in command ? command.interface_instance_id
    : 'interface_binding_id' in command ? usages.find((row) => row.id === command.interface_binding_id)?.interface_instance_id : undefined;
  const instance = instances.find((row) => row.id === instanceId);
  const name = instance ? instanceLabel(t, instance, instances) : '';
  const roleLabel = (role: string) => getRoleLabel(t, role, data?.source_application_name, data?.target_application_name);
  const cellName = (row: InterfaceInstanceRow, leg: { leg_type: InterfaceLegRow['leg_type'] }) => `${legTypeLabel(t, leg.leg_type)} · ${instanceLabel(t, row, instances)}`;

  const preview = (next: InterfaceInstanceCommand) => { setAnchor(null); if (complex) return editor.submit(next); setCommand(next); change.requestPreview(next); };
  const save = (next: InterfaceInstanceCommand, ends: BindingEnds | null = null) => { if (complex) return editor.submit(next); setCommand(next); setSentEnds(ends); void change.apply(next); };

  const removesInstance = (shown: InterfaceInstanceChangePreview) => shown.removes.some((item) => item.table === 'interface_instances');
  const effects = (shown: InterfaceInstanceChangePreview) => {
    if (shown.command.operation === 'reclassify_instance' && instance) {
      const rules = shown.mapping_rules;
      const list = (key: string, items: Array<{ title: string }> = []) => items.length > 0
        && <Typography sx={textSx}>{t(`${base}.${key}`, { names: items.map((rule) => rule.title).join(', ') })}</Typography>;
      return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          <Typography sx={textSx}>{t(`${base}.environmentChange`, { from: environmentLabel(t, instance.environment), to: environmentLabel(t, shown.command.environment) })}</Typography>
          {list('rulesApplicable', rules?.applicable)}
          {list('rulesInapplicable', rules?.inapplicable)}
          {shown.signals.some((signal) => signal.code === 'INTERFACE_INSTANCE_LABEL_AMBIGUOUS') && <Typography sx={textSx}>{t(`${base}.sameName`)}</Typography>}
        </Box>
      );
    }
    if (shown.command.operation !== 'delete_instance' && shown.command.operation !== 'delete_binding') return null;
    // The preview counts; the read names those it knows.
    const removedIds = shown.removes.filter((item) => item.table === 'interface_bindings').map((item) => item.id);
    const named = removedIds.flatMap((id) => usages.filter((row) => row.id === id));
    const others = removedIds.length - named.length;
    const links = shown.removes.filter((item) => item.table === 'interface_connection_links').length;
    const kept = [...new Set(named.filter((row) => row.shared_leg_name).map((row) => t(
      row.shared_config_id ? `${base}.sharedConfiguration` : `${base}.halfInterface`, { name: row.shared_leg_name },
    )))];
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Typography sx={textSx}>{t(`${base}.bindingsRemoved`, { count: removedIds.length })}</Typography>
        <Box component="ul" sx={listSx}>
          {named.map((row) => <li key={row.id}>{usageText(t, row)}</li>)}
          {others > 0 && <li>{t(`${base}.otherBindings`, { count: others })}</li>}
        </Box>
        {links > 0 && <Typography sx={textSx}>{t(`${base}.linksRemoved`, { count: links })}</Typography>}
        {kept.length > 0 && <Typography sx={textSx}>{t(`${base}.sharedKept`, { names: kept.join(', ') })}</Typography>}
        {shown.command.operation === 'delete_binding' && removesInstance(shown) && instance
          && <Typography sx={textSx}>{t(`${base}.instanceRemoved`, { name })}</Typography>}
      </Box>
    );
  };

  const gaps = (shown: InterfaceInstanceChangePreview) => {
    const attachment = shown.command.operation === 'reclassify_instance' || shown.command.operation === 'create_instance'
      ? shown.command.environment : instance?.environment ?? '';
    const items = (gap: EnvironmentGap) => {
      const path = gap.after ?? gap.before!;
      const leg = legTypeLabel(t, legs.get(path.interface_leg_id)?.leg_type);
      return gapKeys(path, gap.after ? attachment : instance?.environment ?? '').map((key) => (
        <li key={`${gap.change}-${gap.binding_id}-${key}`}>
          {leg ? t(`${base}.gapOfLeg`, { leg, gap: t(`components.interfacePath.gaps.${key}`) }) : t(`components.interfacePath.gaps.${key}`)}
        </li>
      ));
    };
    const groups = (['created', 'changed', 'removed'] as const).filter((key) => shown.gaps[key].length > 0);
    if (groups.length === 0) return null;
    return groups.map((key) => (
      <Box key={key}>
        <Typography sx={textSx}>{t(`${base}.gaps.${key}`)}</Typography>
        <Box component="ul" sx={listSx}>{shown.gaps[key].flatMap(items)}</Box>
      </Box>
    ));
  };

  const blocker = ({ code, params }: InterfaceChangeBlocker) => {
    const usage = usages.find((row) => row.id === params.binding);
    // The window's title names the cell a binding command writes.
    if (PATH_BLOCKERS[code]) return t(`${base}.blockers.${PATH_BLOCKERS[code]}`);
    if (code === 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE') return t(`${base}.blockers.companiesOutOfScope`);
    if (code === 'INTERFACE_INSTANCE_DUPLICATE_PATH') return t(`${base}.blockers.duplicatePath`);
    if (code === 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE') {
      // The deployment as the diagram names it; the server's label is not shown.
      const side = params.side === 'source' || params.side === 'target' ? params.side : null;
      const companiesText = typeof params.companies === 'string' ? params.companies : '';
      // The deployment the command names, else the stored one.
      const sent = side && sentEnds?.[side];
      const named = sent && command && (command.operation === 'create_binding' || command.operation === 'create_instance'
        || (command.operation === 'update_binding' && command[`${side}_instance_id`] === sent.id));
      const leg = usage?.leg_type ?? legs.get(command?.operation === 'create_binding' ? command.interface_leg_id
        : command?.operation === 'create_instance' ? command.bindings[0]?.interface_leg_id ?? '' : '')?.leg_type;
      const deployment = named ? deploymentText(t, sent.application_name, sent)
        : usage && side ? deploymentText(t, usage[`${side}_application_name`], usage[`${side}_deployment`]) : null;
      if (!deployment || !leg) return t(`${base}.blockers.deploymentOutOfRuleUnnamed`, { companies: companiesText });
      return t(`${base}.blockers.deploymentOutOfRule`, { leg: legTypeLabel(t, leg), companies: companiesText, deployment });
    }
    if (code === 'INTERFACE_BINDING_TAKEN' && command?.operation === 'create_instance' && takenNew.length > 0) {
      // `new:i` is the binding of the same rank in the command.
      const names = takenNew.map((row) => legTypeLabel(t, legs.get(command.bindings[Number(String(row.params.binding).slice(4))]?.interface_leg_id ?? '')?.leg_type));
      if (names.every(Boolean)) return t(`${base}.blockers.bindingTakenLegs`, { count: names.length, legs: names.join(', ') });
    }
    if (code === 'INTERFACE_BINDING_TAKEN') return usage ? t(`${base}.blockers.bindingTaken`, { binding: usageText(t, usage) }) : t(`${base}.blockers.bindingTakenHere`);
    return null;
  };

  const operation = command?.operation;
  const subtitle = (operation === 'delete_instance' || (operation === 'delete_binding' && change.preview && removesInstance(change.preview))) && instance
    ? [labelFor('lifecycleStatus', instance.lifecycle) || instance.lifecycle, restrictionText(t, instance, companies)].filter(Boolean).join(' · ')
    : undefined;

  const renderActions = (row: InterfaceInstanceRow) => (
    <Button variant="action" sx={{ minWidth: 0, px: 0.75 }} aria-label={t(`${base}.actions`, { name: instanceLabel(t, row, instances) })}
      onClick={(event) => { setAnchor(event.currentTarget); setMenuInstance(row); }}>
      <MoreHorizIcon sx={{ fontSize: 16 }} />
    </Button>
  );
  const renderCellAction = (row: InterfaceInstanceRow, leg: InterfaceLegRow, usage: InstanceUsage | null) => (usage ? (
    <IconButton size="small" sx={iconSx} aria-label={t(`${base}.actions`, { name: cellName(row, leg) })}
      onClick={(event) => { setCellAnchor(event.currentTarget); setMenuCell({ instance: row, leg, usage }); }}>
      <MoreHorizIcon sx={{ fontSize: 16 }} />
    </IconButton>
  ) : canManage && (
    <IconButton size="small" sx={iconSx} aria-label={t(`${base}.path.addBinding`, { name: cellName(row, leg) })}
      onClick={() => setCell({ instance: row, leg, usage: null })}>
      <AddIcon sx={{ fontSize: 16 }} />
    </IconButton>
  ));
  const openCell = (instance: InterfaceInstanceRow, leg: InterfaceLegRow, usage: InstanceUsage | null, links = false) => {
    if (!usage && instance.excluded_leg_ids?.includes(leg.id)) {
      if (complex && canManage) void editor.submit(
        { operation: 'update_instance', interface_instance_id: instance.id }, [], undefined, [{ leg_id: leg.id, excluded: false }],
      );
      return;
    }
    setNetwork(links);
    setCell({ instance, leg, usage });
  };
  // A leg takes several bindings in one instance with the editor; a single one without it.
  const addableLegs = (row: InterfaceInstanceRow) => ordered.filter((leg) => !row.excluded_leg_ids?.includes(leg.id)
    && (complex || !row.usages.some((usage) => usage.interface_leg_id === leg.id)));
  const tabAction = ordered.length > 0 && <Button variant="action-primary" startIcon={<AddIcon />} onClick={() => setAdding(true)}>{t(`${base}.add`)}</Button>;
  const shownCell = menuCell?.usage;

  const title = () => {
    if (operation === 'create_instance') return t(forCompany ? `${base}.forCompany.action` : `${base}.add`);
    const usage = command && 'interface_binding_id' in command ? usages.find((row) => row.id === command.interface_binding_id) : undefined;
    const leg = command?.operation === 'create_binding' ? legs.get(command.interface_leg_id) : legs.get(usage?.interface_leg_id ?? '');
    if (operation === 'delete_binding') return t(`${base}.path.removeTitle`, { name: instance && leg ? cellName(instance, leg) : name });
    if ((operation === 'create_binding' || operation === 'update_binding') && instance && leg) return cellName(instance, leg);
    return t(`${base}.${operation === 'delete_instance' ? 'deleteTitle' : operation === 'reclassify_instance' ? 'moveTitle' : 'editTitle'}`, { name });
  };

  // The view of a cell: all a reader is offered.
  const cellMenu = (
    <Menu anchorEl={cellAnchor} open={!!cellAnchor} onClose={() => setCellAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
      <MenuItem sx={drawerMenuItemSx} onClick={() => { setNetwork(false); setCell(menuCell); setCellAnchor(null); }}>
        {t(shownCell?.shared_config_id || !canManage ? 'common:buttons.view' : 'common:buttons.edit')}
      </MenuItem>
      {canManage && shownCell && !shownCell.shared_config_id && (
        <MenuItem sx={drawerMenuItemSx} onClick={() => { setCellAnchor(null); preview({ operation: 'delete_binding', interface_binding_id: shownCell.id }); }}>
          {t('common:buttons.remove')}
        </MenuItem>
      )}
      {canManage && menuCell && sharing.menuItems(menuCell, () => setCellAnchor(null))}
    </Menu>
  );
  const cellDialog = cell && data && (complex
    ? <TreatmentDialog data={data} onMapping={onMapping} cell={{ ...cell, leg: cell.leg as Stage }} readOnly={!canManage}
        refresh={readAgain} saving={editor.saving} onSave={editor.submit} onClose={() => setCell(null)} network={network} />
    : <BindingDialog network={network} interfaceId={data.id} instance={cell.instance} leg={cell.leg} legs={ordered} usage={cell.usage}
      title={cellName(cell.instance, cell.leg)} roleLabel={roleLabel} saving={change.applying}
      onSave={save} onRemove={preview} onClose={() => setCell(null)} onGone={readAgain} readOnly={!canManage}
      {...(canManage ? sharing.bindingExtras(cell, change.applying) : {})} />
  );

  const dialogs = !canManage ? <>{cellMenu}{cellDialog}</> : (
    <>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <MenuItem sx={drawerMenuItemSx} onClick={() => { setEditing(menuInstance); setAnchor(null); }}>{t('common:buttons.edit')}</MenuItem>
        {menuInstance && addableLegs(menuInstance).length > 0 && (
          <MenuItem sx={drawerMenuItemSx} onClick={() => { setPicking({ instance: menuInstance, what: 'leg' }); setAnchor(null); }}>{t(`${base}.addBindingAction`)}</MenuItem>
        )}
        {!complex && menuInstance && menuInstance.usages.length > 0 && companies.some((company) => !menuInstance.restriction.includes(company.id)) && (
          <MenuItem sx={drawerMenuItemSx} onClick={() => { setForCompany(menuInstance); setAnchor(null); }}>{t(`${base}.forCompany.action`)}</MenuItem>
        )}
        <MenuItem sx={drawerMenuItemSx} onClick={() => { if (menuInstance) setPicking({ instance: menuInstance, what: 'environment' }); setAnchor(null); }}>{t(`${base}.changeEnvironment`)}</MenuItem>
        <Divider />
        <MenuItem sx={drawerMenuItemSx} onClick={() => menuInstance && preview({ operation: 'delete_instance', interface_instance_id: menuInstance.id })}>{t('common:buttons.delete')}</MenuItem>
      </Menu>
      {picking?.what === 'leg' && (
        <PickDialog title={t(`${base}.addBindingAction`)} subtitle={instanceLabel(t, picking.instance, instances)}
          items={addableLegs(picking.instance).map((leg) => ({ key: leg.id, label: [legTypeLabel(t, leg.leg_type), stepLabel(leg)].filter(Boolean).join(' · ') }))}
          onPick={(id) => { const leg = legs.get(id); setPicking(null); if (leg) openCell(picking.instance, leg, null); }}
          onClose={() => setPicking(null)} />
      )}
      {picking?.what === 'environment' && (
        <PickDialog title={t(`${base}.moveTitle`, { name: instanceLabel(t, picking.instance, instances) })}
          items={APPLICATION_ENVIRONMENTS.filter((env) => env.value !== picking.instance.environment).map((env) => ({ key: env.value, label: t(env.labelKey) }))}
          onPick={(environment) => { const id = picking.instance.id; setPicking(null); preview({ operation: 'reclassify_instance', interface_instance_id: id, environment }); }}
          onClose={() => setPicking(null)} />
      )}
      {cellMenu}
      {adding && data && (
        <AddInstanceDialog data={data} saving={change.applying || editor.saving}
          onSave={complex ? editor.submit : next => save(next as InterfaceInstanceCommand)} onClose={() => setAdding(false)} />
      )}
      {forCompany && data && (
        // Hidden under its preview, kept: a preview closed without writing comes back to its choices.
        <CompanyInstanceDialog data={data} instance={forCompany} open={!change.open}
          title={t(`${base}.forCompany.title`, { name: instanceLabel(t, forCompany, instances) })}
          onContinue={(next) => { setSentEnds(null); preview(next); }} onClose={() => setForCompany(null)} />
      )}
      {cellDialog}
      {editing && (
        <InstanceEditDialog instance={editing} title={t(`${base}.editTitle`, { name: instanceLabel(t, editing, instances) })}
          companies={companies} saving={change.applying || editor.saving} onSave={save} onClose={() => setEditing(null)} />
      )}
      <InterfaceChangeDialog<InterfaceInstanceCommand>
        change={shownChange}
        title={title()}
        subtitle={subtitle}
        confirmLabel={operation === 'delete_instance' ? t('common:buttons.delete') : operation === 'reclassify_instance' ? t(`${base}.move`)
          : operation === 'delete_binding' ? t('common:buttons.remove') : operation === 'create_instance' ? t('common:buttons.add') : t('common:buttons.save')}
        confirmVariant={operation === 'delete_instance' || operation === 'delete_binding' ? 'action-danger' : undefined}
        renderEffects={effects}
        renderGaps={gaps}
        renderBlocker={blocker}
      />
      {sharing.dialogs}
      {editor.dialog}
    </>
  );

  return { renderActions, renderCellAction, openCell, tabAction, dialogs };
}
