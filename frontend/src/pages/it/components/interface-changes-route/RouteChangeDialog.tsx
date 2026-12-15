import React from 'react';
import { Box, MenuItem, Select, Typography } from '@mui/material';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import type { InterfaceChangeBlocker, InterfaceRouteChangeCommand, InterfaceRouteChangePreview } from '../../../../api/endpoints/interfaceChanges';
import { PropertyRow } from '../../../../components/design';
import InterfaceChangeDialog from '../../../../components/interface-changes/InterfaceChangeDialog';
import { useInterfaceChange } from '../../../../components/interface-changes/useInterfaceChange';
import { drawerMenuItemSx, drawerSelectSx } from '../../../../theme/formSx';
import { legTypeLabel, routeTypeLabel } from '../../../../utils/interfaceLegType';
import { deploymentText, instanceLabel, usageText } from '../interface-instances/labels';
import type { InstanceUsage, InterfaceInstancesRead } from '../interface-instances/types';
import { useSharingWords, type SharingLeg } from '../interface-sharing/sharedLegs';
import type { ApplicationOption, InterfaceDetail } from '../interface-workspace/types';
import { ROUTE_LEGS, ruleLegsKey } from './routeChange';

type MappingRule = { id: string; title: string; applies_to_leg_id?: string | null };
type ConnectionLink = { connection: { id: string; name?: string | null; connection_reference?: string | null } };

const base = 'workspace.interface.routeChange';
const instancesBase = 'workspace.interface.instances';
const REMOVE = 'remove';
/** Not a refusal of the server: the confirmation waits for a choice on every mapping rule. */
const RULES_TO_PLACE = 'mapping_rules_to_place';
const textSx = { fontSize: 13 } as const;
const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;
const BLOCKER_KEYS: Record<string, string> = {
  INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE: 'deploymentOutOfRule',
  INTERFACE_PATH_WRONG_APPLICATION: 'wrongApplication',
  INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED: 'middlewareNotDeclared',
};

export type RouteChangeDialogProps = {
  /** The interface as read before the change. */
  intf: InterfaceDetail;
  /** The change asked for, with the values just given; null while none is. */
  command: InterfaceRouteChangeCommand | null;
  /** Cancel or Escape: nothing is written. */
  onClose: () => void;
  /** The change is written. */
  onApplied: () => void;
};

/**
 * The preview of a change of an interface's route, source, target or middleware, and its
 * confirmation. The preview gives ids: the window names them from the interface's reads. Each
 * mapping rule limited to a removed leg waits for the person's choice (a leg of the new route, or
 * its removal); a choice that changes the command asks for its preview again.
 */
export default function RouteChangeDialog({ intf, command, onClose, onApplied }: RouteChangeDialogProps) {
  const { t, i18n } = useTranslation(['it', 'common']);
  const words = useSharingWords();
  const queryClient = useQueryClient();
  const interfaceId = command?.interface_id ?? intf.id;
  const change = useInterfaceChange<InterfaceRouteChangeCommand>(() => {
    void queryClient.invalidateQueries({ queryKey: ['interface-instances', interfaceId] });
    void queryClient.invalidateQueries({ queryKey: ['interface-route-change', interfaceId] });
    onApplied();
  });
  // The command of the preview shown, and the choice made for each mapping rule (a leg type, or its removal).
  const [sent, setSent] = React.useState<InterfaceRouteChangeCommand | null>(null);
  const [choices, setChoices] = React.useState<Record<string, string>>({});
  const { requestPreview } = change;
  React.useEffect(() => {
    if (!command) return;
    setSent(command);
    setChoices({});
    requestPreview(command);
  }, [command, requestPreview]);

  const open = !!command;
  const shown = change.preview;
  const ruleIds = shown ? [...shown.removes, ...shown.updates].filter((item) => item.table === 'interface_mapping_rules').map((item) => item.id) : [];
  const unlinkedIds = shown?.connections_unlinked.ids ?? [];
  const read = useQuery({
    queryKey: ['interface-instances', interfaceId],
    enabled: open,
    queryFn: async ({ signal }) => (await api.get<InterfaceInstancesRead>(`/interfaces/${interfaceId}`, {
      params: { include: 'instances,legs' }, signal,
    })).data,
  });
  const rules = useQuery({
    queryKey: ['interface-route-change', interfaceId, 'mapping-rules'],
    enabled: ruleIds.length > 0,
    queryFn: async ({ signal }) => {
      const sets = (await api.get<{ items: Array<{ id: string }> }>(`/interfaces/${interfaceId}/mapping-sets`, { signal })).data.items;
      const pages = await Promise.all(sets.map(async (set) => (
        await api.get<{ items: MappingRule[] }>(`/interfaces/mapping-sets/${set.id}/rules`, { signal })).data.items));
      return pages.flat();
    },
  });
  const connections = useQuery({
    queryKey: ['interface-route-change', interfaceId, 'connections'],
    enabled: unlinkedIds.length > 0,
    queryFn: async ({ signal }) => (await api.get<{ items: ConnectionLink[] }>(`/interfaces/${interfaceId}/connection-links`, { signal })).data.items,
  });
  // The applications named before and after, read as the application picker reads them.
  const appIds = command ? [...new Set([
    command.source_application_id, command.target_application_id, ...command.middleware_application_ids ?? [],
    ...(command.middleware_application_ids ? intf.middleware_application_ids ?? [] : []),
  ].filter((id): id is string => !!id))] : [];
  const apps = useQueries({
    queries: appIds.map((id) => ({
      queryKey: ['applications', 'by-id', id],
      queryFn: async () => (await api.get<ApplicationOption>(`/applications/${id}`)).data,
    })),
  });
  const appName = (id: string | null | undefined, known?: string | null) => {
    if (!id) return t('common:selects.notSet');
    if (known) return known;
    const found = apps[appIds.indexOf(id)];
    return found?.data?.name ?? t(found?.isError ? `${base}.unknownApplication` : 'common:status.loading');
  };

  const data = read.data;
  const usages: Array<[string | null, InstanceUsage]> = data ? [
    ...data.instances.flatMap((row) => row.usages.map((usage): [string | null, InstanceUsage] => [instanceLabel(t, row, data.instances), usage])),
    ...data.unassigned_bindings.map((usage): [string | null, InstanceUsage] => [null, usage]),
  ] : [];

  const legsOf = (next: Record<string, string>) => Object.fromEntries(ruleIds.filter((id) => next[id] && next[id] !== REMOVE).map((id) => [id, next[id]]));
  const toPlace = ruleIds.some((id) => !choices[id]) || ruleLegsKey(legsOf(choices)) !== ruleLegsKey(sent?.mapping_rule_legs);
  const choose = (ruleId: string, value: string) => {
    const next = { ...choices, [ruleId]: value };
    setChoices(next);
    if (!sent || ruleIds.some((id) => !next[id])) return;
    const legs = legsOf(next);
    if (ruleLegsKey(legs) === ruleLegsKey(sent.mapping_rule_legs)) return;
    const { mapping_rule_legs: _held, ...rest } = sent;
    const again = Object.keys(legs).length ? { ...rest, mapping_rule_legs: legs } : rest;
    setSent(again);
    requestPreview(again);
  };

  const changeLines = (asked: InterfaceRouteChangePreview['command']) => {
    const line = (field: string, from: string, to: string) => (
      <Typography key={field} sx={textSx}>{t(`${base}.fieldChange`, { field: t(`workspace.interface.fields.${field}`), from, to })}</Typography>
    );
    const names = (ids: readonly string[]) => (ids.length ? ids.map((id) => appName(id)).join(', ') : t('common:selects.notSet'));
    const before = intf.middleware_application_ids ?? [];
    return [
      asked.integration_route_type && asked.integration_route_type !== intf.integration_route_type
        && line('routeType', routeTypeLabel(t, intf.integration_route_type), routeTypeLabel(t, asked.integration_route_type)),
      asked.source_application_id && asked.source_application_id !== intf.source_application_id
        && line('sourceApplication', appName(intf.source_application_id, intf.source_application_name), appName(asked.source_application_id)),
      asked.target_application_id && asked.target_application_id !== intf.target_application_id
        && line('targetApplication', appName(intf.target_application_id, intf.target_application_name), appName(asked.target_application_id)),
      asked.middleware_application_ids && [...asked.middleware_application_ids].sort().join() !== [...before].sort().join()
        && line('middlewareApplications', names(before), names(asked.middleware_application_ids)),
    ];
  };

  const effects = (preview: InterfaceRouteChangePreview) => {
    if (!preview.route_changed) {
      return <Box>{changeLines(preview.command)}<Typography sx={textSx}>{t(`${base}.nothingRemoved`)}</Typography></Box>;
    }
    const removed = (table: string) => preview.removes.filter((item) => item.table === table).map((item) => item.id);
    const instanceIds = removed('interface_instances');
    const bindingIds = new Set(removed('interface_bindings'));
    const links = removed('interface_connection_links').length;
    const named = usages.filter(([, usage]) => bindingIds.has(usage.id));
    const removedInstances = data?.instances.filter((row) => instanceIds.includes(row.id)) ?? [];
    const { count: unlinked, ids } = preview.connections_unlinked;
    const connectionNames = (ids ?? []).flatMap((id) => {
      const found = connections.data?.find((link) => link.connection.id === id)?.connection;
      return found && (found.name || found.connection_reference) ? [found.name || found.connection_reference!] : [];
    });
    // What stays: the half-interfaces of the legs replaced, the shared configurations of the bindings removed.
    const kept = data ? [...new Set([
      ...(data.legs as SharingLeg[]).filter((leg) => leg.shared_leg_id && leg.shared_leg_name).map((leg) => t(`${instancesBase}.halfInterface`, { name: leg.shared_leg_name })),
      ...named.filter(([, usage]) => usage.shared_config_id && usage.shared_leg_name).map(([, usage]) => t(`${instancesBase}.sharedConfiguration`, { name: usage.shared_leg_name })),
    ])] : [];
    const legTypes = ROUTE_LEGS[preview.command.integration_route_type ?? intf.integration_route_type] ?? [];
    const ruleName = (id: string, index: number) => {
      const rule = rules.data?.find((row) => row.id === id);
      if (!rule) return t(`${base}.ruleUnnamed`, { number: index + 1 });
      const leg = data?.legs.find((row) => row.id === rule.applies_to_leg_id)?.leg_type;
      return leg ? t(`${base}.ruleOfLeg`, { rule: rule.title, leg: legTypeLabel(t, leg) }) : rule.title;
    };
    const others = (count: number) => count > 0 && <li>{t(`${instancesBase}.otherBindings`, { count })}</li>;
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Box>{changeLines(preview.command)}</Box>
        {instanceIds.length > 0 && (
          <Box>
            <Typography sx={textSx}>{t(`${base}.instancesRemoved`, { count: instanceIds.length })}</Typography>
            {data && (
              <Box component="ul" sx={listSx}>
                {removedInstances.map((row) => <li key={row.id}>{instanceLabel(t, row, data.instances)}</li>)}
                {others(instanceIds.length - removedInstances.length)}
              </Box>
            )}
          </Box>
        )}
        {bindingIds.size > 0 && (
          <Box>
            <Typography sx={textSx}>{t(`${base}.bindingsRemoved`, { count: bindingIds.size })}</Typography>
            {data && (
              <Box component="ul" sx={listSx}>
                {named.map(([instance, usage]) => (
                  <li key={usage.id}>{instance ? t(`${base}.bindingOf`, { instance, binding: usageText(t, usage) }) : usageText(t, usage)}</li>
                ))}
                {others(bindingIds.size - named.length)}
              </Box>
            )}
          </Box>
        )}
        {links > 0 && <Typography sx={textSx}>{t(`${instancesBase}.linksRemoved`, { count: links })}</Typography>}
        {unlinked > 0 && (
          <Box>
            <Typography sx={textSx}>{t(`${base}.connectionsUnlinked`, { count: unlinked })}</Typography>
            {connectionNames.length > 0 && (
              <Box component="ul" sx={listSx}>
                {connectionNames.map((name, index) => <li key={`${name}-${index}`}>{name}</li>)}
                {others(unlinked - connectionNames.length)}
              </Box>
            )}
          </Box>
        )}
        {kept.length > 0 && <Typography sx={textSx}>{t(`${instancesBase}.sharedKept`, { names: kept.join(', ') })}</Typography>}
        <Typography sx={textSx}>{t(`${base}.legsCreated`, { names: legTypes.map((type) => legTypeLabel(t, type)).join(', ') })}</Typography>
        {ruleIds.length > 0 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography sx={{ ...textSx, fontWeight: 500 }}>{t(`${base}.rulesHeading`)}</Typography>
            {rules.isLoading && <Typography role="status" sx={{ ...textSx, color: 'kanap.text.secondary' }}>{t('common:status.loading')}</Typography>}
            {ruleIds.map((id, index) => {
              const name = ruleName(id, index);
              return (
                <PropertyRow key={id} label={name} required>
                  <Select value={choices[id] ?? ''} variant="standard" sx={drawerSelectSx} disabled={change.applying}
                    inputProps={{ 'aria-label': name }} onChange={(event) => choose(id, String(event.target.value))}>
                    {legTypes.map((type) => <MenuItem key={type} value={type} sx={drawerMenuItemSx}>{legTypeLabel(t, type)}</MenuItem>)}
                    <MenuItem value={REMOVE} sx={drawerMenuItemSx}>{t(`${base}.ruleRemove`)}</MenuItem>
                  </Select>
                </PropertyRow>
              );
            })}
          </Box>
        )}
      </Box>
    );
  };

  const blocker = (item: InterfaceChangeBlocker) => {
    const { code, params } = item;
    if (code === RULES_TO_PLACE) return t(`${base}.rulesToPlace`);
    if (code === 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE') return t(`${instancesBase}.blockers.companiesOutOfScope`);
    const key = BLOCKER_KEYS[code];
    if (key) {
      // The binding as the instances tab names it; the server's label is not shown.
      const usage = usages.find(([, row]) => row.id === params.binding)?.[1];
      const side = params.side === 'source' || params.side === 'target' ? params.side : null;
      return usage?.leg_type && side
        ? t(`${base}.blockers.${key}`, { leg: legTypeLabel(t, usage.leg_type), deployment: deploymentText(t, usage[`${side}_application_name`], usage[`${side}_deployment`]) })
        : t(`${base}.blockers.${key}Unnamed`);
    }
    if (code.startsWith('INTERFACE_SHARING_')) return words.blocker(item) ?? t(`${base}.blockers.sharing`);
    if (code.startsWith('INTERFACE_PATH_')) return t(`${base}.blockers.path`);
    if (code === 'INTERFACE_ROUTE_CHANGE_LEG_TYPE_ABSENT') return t(`${base}.blockers.legTypeAbsent`);
    // A code the error texts know keeps them; any other gets the screen's sentence, never the server's.
    return i18n.exists(`errors:${code}`) ? null : t(`${base}.blockers.other`);
  };

  // The confirmation waits for every mapping rule's choice, and for the preview of the command they make.
  const placing = !!shown && toPlace;
  const windowChange = {
    ...change,
    close: () => {
      if (change.applying) return;
      change.close();
      onClose();
    },
    blockers: placing ? [...change.blockers, { code: RULES_TO_PLACE, message: '', params: {} }] : change.blockers,
    confirm: placing ? () => Promise.resolve(undefined) : change.confirm,
  };

  return (
    <InterfaceChangeDialog<InterfaceRouteChangeCommand>
      change={windowChange}
      title={t(`${base}.title`)}
      subtitle={[intf.interface_reference, intf.name].filter(Boolean).join(' · ')}
      confirmLabel={t(`${base}.title`)}
      confirmVariant={shown && shown.removes.length > 0 ? 'action-danger' : undefined}
      width={560}
      renderEffects={effects}
      renderBlocker={blocker}
    />
  );
}
