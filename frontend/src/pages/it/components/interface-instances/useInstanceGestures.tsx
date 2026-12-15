import React from 'react';
import { Box, Divider, IconButton, ListSubheader, Menu, MenuItem, Typography } from '@mui/material';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { useTranslation } from 'react-i18next';
import type { EnvironmentGap, InterfaceChangeBlocker, InterfaceInstanceChangePreview, InterfaceInstanceCommand } from '../../../../api/endpoints/interfaceChanges';
import InterfaceChangeDialog from '../../../../components/interface-changes/InterfaceChangeDialog';
import { useInterfaceChange } from '../../../../components/interface-changes/useInterfaceChange';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { APPLICATION_ENVIRONMENTS, environmentLabel } from '../../../../utils/applicationEnvironments';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import InstanceEditDialog from './InstanceEditDialog';
import { gapKeys, instanceLabel, usageText } from './labels';
import type { InterfaceInstanceRow, InterfaceInstancesRead } from './types';

const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;
const textSx = { fontSize: 13 } as const;

/**
 * The gestures on an interface instance: edit its name, lifecycle and companies, move it to another
 * environment, delete it. Each goes through one change of the interface model, one write at a time;
 * the window names what its preview gives by ids, from the interface's read. `onApplied` reads it again.
 */
export function useInstanceGestures(data: InterfaceInstancesRead | undefined, onApplied: () => void) {
  const { t } = useTranslation(['it', 'common']);
  const base = 'workspace.interface.instances';
  const { labelFor } = useItOpsEnumOptions();
  const [menu, setMenu] = React.useState<{ anchor: HTMLElement; instance: InterfaceInstanceRow } | null>(null);
  const [editing, setEditing] = React.useState<InterfaceInstanceRow | null>(null);
  const [command, setCommand] = React.useState<InterfaceInstanceCommand | null>(null);
  const change = useInterfaceChange<InterfaceInstanceCommand>(() => { setEditing(null); onApplied(); });

  const instances = data?.instances ?? [];
  const usages = instances.flatMap((row) => row.usages);
  const legs = new Map((data?.legs ?? []).map((leg) => [leg.id, leg]));
  const instance = instances.find((row) => command && 'interface_instance_id' in command && row.id === command.interface_instance_id);
  const name = instance ? instanceLabel(t, instance, instances) : '';
  const bindingLeg = (id: unknown) => {
    const usage = usages.find((row) => row.id === id);
    return usage ? usageText(t, usage) : '';
  };

  const preview = (next: InterfaceInstanceCommand) => { setMenu(null); setCommand(next); change.requestPreview(next); };
  const save = (next: InterfaceInstanceCommand) => { setCommand(next); void change.apply(next); };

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
    if (shown.command.operation !== 'delete_instance') return null;
    const removed = shown.removes.filter((item) => item.table === 'interface_bindings')
      .flatMap((item) => usages.filter((row) => row.id === item.id));
    const links = shown.removes.filter((item) => item.table === 'interface_connection_links').length;
    const kept = [...new Set(removed.filter((row) => row.shared_leg_name).map((row) => t(
      row.shared_config_id ? `${base}.sharedConfiguration` : `${base}.halfInterface`, { name: row.shared_leg_name },
    )))];
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Typography sx={textSx}>{t(`${base}.bindingsRemoved`, { count: removed.length })}</Typography>
        <Box component="ul" sx={listSx}>{removed.map((row) => <li key={row.id}>{usageText(t, row)}</li>)}</Box>
        {links > 0 && <Typography sx={textSx}>{t(`${base}.linksRemoved`, { count: links })}</Typography>}
        {kept.length > 0 && <Typography sx={textSx}>{t(`${base}.sharedKept`, { names: kept.join(', ') })}</Typography>}
      </Box>
    );
  };

  const gaps = (shown: InterfaceInstanceChangePreview) => {
    const attachment = shown.command.operation === 'reclassify_instance' ? shown.command.environment : instance?.environment ?? '';
    const item = (gap: EnvironmentGap) => {
      const path = gap.after ?? gap.before!;
      const flags = gapKeys(path, gap.after ? attachment : instance?.environment ?? '').map((key) => t(`components.interfacePath.gaps.${key}`));
      return <li key={`${gap.change}-${gap.binding_id}`}>{`${legTypeLabel(t, legs.get(path.interface_leg_id)?.leg_type)}: ${flags.join(', ')}`}</li>;
    };
    const groups = (['created', 'changed', 'removed'] as const).filter((key) => shown.gaps[key].length > 0);
    if (groups.length === 0) return null;
    return groups.map((key) => (
      <Box key={key}>
        <Typography sx={textSx}>{t(`${base}.gaps.${key}`)}</Typography>
        <Box component="ul" sx={listSx}>{shown.gaps[key].map(item)}</Box>
      </Box>
    ));
  };

  const blocker = ({ code, params }: InterfaceChangeBlocker) => {
    if (code === 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE') return t(`${base}.blockers.companiesOutOfScope`);
    if (code === 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE') {
      return t(`${base}.blockers.deploymentOutOfRule`, { binding: bindingLeg(params.binding), deployment: params.deployment, companies: params.companies });
    }
    if (code === 'INTERFACE_BINDING_TAKEN') return t(`${base}.blockers.bindingTaken`, { binding: bindingLeg(params.binding) });
    return null;
  };

  const operation = command?.operation;
  const lifecycle = instance ? labelFor('lifecycleStatus', instance.lifecycle) || instance.lifecycle : '';
  const restricted = instance && instance.restriction.length > 0
    ? t(`${base}.restrictedTo`, { names: instance.effective_companies.map((company) => company.name).join(', ') }) : null;

  const renderActions = (row: InterfaceInstanceRow) => (
    <IconButton size="small" sx={{ p: 0.25 }} aria-label={t(`${base}.actions`, { name: instanceLabel(t, row, instances) })}
      onClick={(event) => setMenu({ anchor: event.currentTarget, instance: row })}>
      <MoreHorizIcon sx={{ fontSize: 16 }} />
    </IconButton>
  );

  const dialogs = (
    <>
      <Menu anchorEl={menu?.anchor} open={!!menu} onClose={() => setMenu(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <MenuItem onClick={() => { setEditing(menu!.instance); setMenu(null); }}>{t('common:buttons.edit')}</MenuItem>
        <Divider />
        <ListSubheader sx={{ lineHeight: '28px' }}>{t(`${base}.moveTo`)}</ListSubheader>
        {APPLICATION_ENVIRONMENTS.filter((env) => env.value !== menu?.instance.environment).map((env) => (
          <MenuItem key={env.value} onClick={() => preview({ operation: 'reclassify_instance', interface_instance_id: menu!.instance.id, environment: env.value })}>
            {t(env.labelKey)}
          </MenuItem>
        ))}
        <Divider />
        <MenuItem onClick={() => preview({ operation: 'delete_instance', interface_instance_id: menu!.instance.id })}>{t('common:buttons.delete')}</MenuItem>
      </Menu>
      {editing && (
        <InstanceEditDialog instance={editing} title={t(`${base}.editTitle`, { name: instanceLabel(t, editing, instances) })}
          companies={data?.effective_companies ?? []} saving={change.applying} onSave={save} onClose={() => setEditing(null)} />
      )}
      <InterfaceChangeDialog<InterfaceInstanceCommand>
        change={change}
        title={operation === 'delete_instance' ? t(`${base}.deleteTitle`, { name })
          : command?.operation === 'reclassify_instance' ? t(`${base}.moveTitle`, { name, environment: environmentLabel(t, command.environment) })
            : t(`${base}.editTitle`, { name })}
        subtitle={operation === 'delete_instance' ? [lifecycle, restricted].filter(Boolean).join(' · ') : undefined}
        confirmLabel={operation === 'delete_instance' ? t('common:buttons.delete') : operation === 'reclassify_instance' ? t(`${base}.move`) : t('common:buttons.save')}
        confirmVariant={operation === 'delete_instance' ? 'action-danger' : undefined}
        renderEffects={effects}
        renderGaps={gaps}
        renderBlocker={blocker}
      />
    </>
  );

  return { renderActions, dialogs };
}
