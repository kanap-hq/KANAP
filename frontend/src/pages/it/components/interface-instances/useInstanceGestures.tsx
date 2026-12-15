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
import { deploymentText, gapKeys, instanceLabel, restrictionText, usageText } from './labels';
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
  // The menu's instance outlives its anchor: the menu still reads it while it fades out.
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const [menuInstance, setMenuInstance] = React.useState<InterfaceInstanceRow | null>(null);
  const [editing, setEditing] = React.useState<InterfaceInstanceRow | null>(null);
  const [command, setCommand] = React.useState<InterfaceInstanceCommand | null>(null);
  const change = useInterfaceChange<InterfaceInstanceCommand>(() => { setEditing(null); onApplied(); });

  const instances = data?.instances ?? [];
  const companies = data?.effective_companies ?? [];
  const usages = instances.flatMap((row) => row.usages);
  const legs = new Map((data?.legs ?? []).map((leg) => [leg.id, leg]));
  const instance = instances.find((row) => command && 'interface_instance_id' in command && row.id === command.interface_instance_id);
  const name = instance ? instanceLabel(t, instance, instances) : '';

  const preview = (next: InterfaceInstanceCommand) => { setAnchor(null); setCommand(next); change.requestPreview(next); };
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
      </Box>
    );
  };

  const gaps = (shown: InterfaceInstanceChangePreview) => {
    const attachment = shown.command.operation === 'reclassify_instance' ? shown.command.environment : instance?.environment ?? '';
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
    if (code === 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE') return t(`${base}.blockers.companiesOutOfScope`);
    if (code === 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE') {
      // The deployment as the matrix names it; the server's label is not shown.
      const side = params.side === 'source' || params.side === 'target' ? params.side : null;
      const companiesText = typeof params.companies === 'string' ? params.companies : '';
      if (!usage || !side) return t(`${base}.blockers.deploymentOutOfRuleUnnamed`, { companies: companiesText });
      return t(`${base}.blockers.deploymentOutOfRule`, {
        leg: legTypeLabel(t, usage.leg_type), companies: companiesText,
        deployment: deploymentText(t, usage[`${side}_application_name`], usage[`${side}_deployment`]),
      });
    }
    if (code === 'INTERFACE_BINDING_TAKEN' && usage) return t(`${base}.blockers.bindingTaken`, { binding: usageText(t, usage) });
    return null;
  };

  const operation = command?.operation;
  const subtitle = operation === 'delete_instance' && instance
    ? [labelFor('lifecycleStatus', instance.lifecycle) || instance.lifecycle, restrictionText(t, instance, companies)].filter(Boolean).join(' · ')
    : undefined;

  const renderActions = (row: InterfaceInstanceRow) => (
    <IconButton size="small" sx={{ p: 0.25 }} aria-label={t(`${base}.actions`, { name: instanceLabel(t, row, instances) })}
      onClick={(event) => { setAnchor(event.currentTarget); setMenuInstance(row); }}>
      <MoreHorizIcon sx={{ fontSize: 16 }} />
    </IconButton>
  );

  const dialogs = (
    <>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <MenuItem onClick={() => { setEditing(menuInstance); setAnchor(null); }}>{t('common:buttons.edit')}</MenuItem>
        <Divider />
        <ListSubheader sx={{ lineHeight: '28px' }}>{t(`${base}.moveTo`)}</ListSubheader>
        {menuInstance && APPLICATION_ENVIRONMENTS.filter((env) => env.value !== menuInstance.environment).map((env) => (
          <MenuItem key={env.value} onClick={() => preview({ operation: 'reclassify_instance', interface_instance_id: menuInstance.id, environment: env.value })}>
            {t(env.labelKey)}
          </MenuItem>
        ))}
        <Divider />
        <MenuItem onClick={() => menuInstance && preview({ operation: 'delete_instance', interface_instance_id: menuInstance.id })}>{t('common:buttons.delete')}</MenuItem>
      </Menu>
      {editing && (
        <InstanceEditDialog instance={editing} title={t(`${base}.editTitle`, { name: instanceLabel(t, editing, instances) })}
          companies={companies} saving={change.applying} onSave={save} onClose={() => setEditing(null)} />
      )}
      <InterfaceChangeDialog<InterfaceInstanceCommand>
        change={change}
        title={t(`${base}.${operation === 'delete_instance' ? 'deleteTitle' : operation === 'reclassify_instance' ? 'moveTitle' : 'editTitle'}`, { name })}
        subtitle={subtitle}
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
