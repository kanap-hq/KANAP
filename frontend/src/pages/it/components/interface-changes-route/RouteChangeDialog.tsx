import React from 'react';
import { Box, Typography } from '@mui/material';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { interfaceAccessMeta, useInterfaceQuery } from '../../../../auth/useInterfaceQuery';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import type { InterfaceChangeBlocker, InterfaceRouteChangeCommand, InterfaceRouteChangePreview } from '../../../../api/endpoints/interfaceChanges';
import InterfaceChangeDialog from '../../../../components/interface-changes/InterfaceChangeDialog';
import { useInterfaceChange } from '../../../../components/interface-changes/useInterfaceChange';
import { legTypeLabel, routeTypeLabel } from '../../../../utils/interfaceLegType';
import { deploymentText, instanceLabel, usageText } from '../interface-instances/labels';
import type { InstanceUsage, InterfaceInstancesRead } from '../interface-instances/types';
import { SHARED_LEGS_KEY, useSharingWords, type SharingLeg } from '../interface-sharing/sharedLegs';
import type { ApplicationOption } from '../interface-workspace/types';
import RouteRuleChoices, { REMOVE_RULE } from './RouteRuleChoices';
import { ROUTE_LEGS, ruleLegsKey } from './routeChange';

type Command = InterfaceRouteChangeCommand;
type Preview = InterfaceRouteChangePreview;
/** The interface as this window reads it: instances and legs to name the preview, middleware by name. */
type InterfaceRead = InterfaceInstancesRead & { middleware?: Array<{ name: string }> };
type MappingRule = { id: string; title: string; applies_to_leg_id?: string | null };
type ConnectionLink = { connection: { id: string; name?: string | null; connection_reference?: string | null } };

const base = 'workspace.interface.routeChange';
const instancesBase = 'workspace.interface.instances';
/** Not a refusal of the server: the confirmation waits for a choice on every mapping rule. */
const RULES_TO_PLACE = 'mapping_rules_to_place';
/** Refusals saying that something the command names was removed meanwhile. */
const GONE = ['INTERFACE_MAPPING_RULE_NOT_FOUND', 'INTERFACE_APPLICATION_NOT_FOUND', 'INTERFACE_NOT_FOUND'];
const BLOCKER_KEYS: Record<string, string> = {
  INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE: 'deploymentOutOfRule',
  INTERFACE_PATH_WRONG_APPLICATION: 'wrongApplication',
  INTERFACE_PATH_MIDDLEWARE_NOT_DECLARED: 'middlewareNotDeclared',
};
const textSx = { fontSize: 13 } as const;
const quietSx = { fontSize: 13, color: 'kanap.text.secondary' } as const;
const listSx = { m: 0, pl: 2.5, fontSize: 13 } as const;

const rulesOf = (preview: Preview | null) => (preview
  ? [...preview.removes, ...preview.updates].filter((item) => item.table === 'interface_mapping_rules').map((item) => item.id) : []);
const legsFor = (ids: readonly string[], choices: Record<string, string>) => Object.fromEntries(
  ids.filter((id) => choices[id] && choices[id] !== REMOVE_RULE).map((id) => [id, choices[id]]));
const withLegs = (command: Command, legs: Record<string, string>): Command => {
  const { mapping_rule_legs: _held, ...rest } = command;
  return Object.keys(legs).length ? { ...rest, mapping_rule_legs: legs } : rest;
};

export type RouteChangeDialogProps = {
  /** The change asked for, with the values just given; null while none is. */
  command: Command | null;
  /** Cancel or Escape: nothing is written. */
  onClose: () => void;
  /** The change is written. */
  onApplied: () => void;
};

/**
 * The preview of a change of an interface's route, source, target or middleware, and its
 * confirmation. The preview gives ids: the window names them from its own read of the interface,
 * which also gives what holds before the change. Each mapping rule limited to a removed leg waits
 * for the person's choice (a leg of the new route, or its removal), in the order of the first
 * preview; a choice that changes the command asks for its preview again, the last one shown greyed
 * meanwhile. Nothing here writes until the confirmation.
 */
export default function RouteChangeDialog({ command, onClose, onApplied }: RouteChangeDialogProps) {
  const { t, i18n } = useTranslation(['it', 'common']);
  const words = useSharingWords();
  const queryClient = useQueryClient();
  const interfaceId = command?.interface_id ?? '';
  const change = useInterfaceChange<Command>(() => {
    for (const queryKey of [['interface-instances', interfaceId], ['interface-route-change', interfaceId], [SHARED_LEGS_KEY]]) {
      void queryClient.invalidateQueries({ queryKey });
    }
    onApplied();
  });
  // Each command asked for opens a session: its own read of the interface, its rules, its choices.
  const session = React.useId();
  const version = React.useRef({ command, conflict: '', n: 0 });
  // Refresh all labels together when a conflict replaces the preview, even if the ids are unchanged.
  const conflict = change.changed && change.preview?.fingerprint;
  if (version.current.command !== command || (conflict && version.current.conflict !== conflict)) {
    version.current = { command, conflict: conflict || '', n: version.current.n + 1 };
  }
  const [choices, setChoices] = React.useState<Record<string, string>>({});
  const [order, setOrder] = React.useState<string[]>([]);
  const [last, setLast] = React.useState<Preview | null>(null);
  const [meanwhile, setMeanwhile] = React.useState(false);
  const retried = React.useRef(false);
  const { requestPreview } = change;

  React.useEffect(() => {
    if (!command) return;
    setChoices({});
    setOrder([]);
    setLast(null);
    setMeanwhile(false);
    retried.current = false;
    requestPreview(command);
  }, [command, requestPreview]);

  // A preview received: kept to show while the next one loads; its new rules go after the others.
  React.useEffect(() => {
    const fresh = change.preview;
    if (!fresh) return;
    setLast(fresh);
    retried.current = false;
    const ids = rulesOf(fresh);
    setOrder((prev) => {
      const added = ids.filter((id) => !prev.includes(id));
      return added.length ? [...prev, ...added] : prev;
    });
  }, [change.preview]);

  // Every rule given its choice: the preview of the command they make, when it is not the preview
  // shown (the command confirmed is always the one of the preview shown).
  React.useEffect(() => {
    const fresh = change.preview;
    if (!fresh || change.loading || change.applying || !command) return;
    const ids = rulesOf(fresh);
    if (ids.some((id) => !choices[id])) return;
    const legs = legsFor(ids, choices);
    if (ruleLegsKey(legs) !== ruleLegsKey(fresh.command.mapping_rule_legs)) requestPreview(withLegs(command, legs));
  }, [change.preview, change.loading, change.applying, choices, command, requestPreview]);

  // Something the command names was removed meanwhile: the preview of the change asked for is read
  // once more (the rules' legs follow once it shows), and a second refusal stands.
  React.useEffect(() => {
    const code = change.errorCode;
    if (!code || !GONE.includes(code) || !command || change.loading || change.applying || retried.current) return;
    retried.current = true;
    version.current.n += 1;
    setMeanwhile(true);
    requestPreview(command);
  }, [change.errorCode, change.loading, change.applying, command, requestPreview]);

  const open = !!command;
  const stale = !change.preview && change.loading && !!last;
  const shown = change.preview ?? (stale ? last : null);
  const ruleIds = order.filter((id) => rulesOf(shown).includes(id));
  const scope = (part: string) => ['interface-route-change', interfaceId, part, session, version.current.n];
  const read = useInterfaceQuery({
    queryKey: scope('interface'),
    enabled: open,
    queryFn: async ({ signal }) => (await api.get<InterfaceRead>(`/interfaces/${interfaceId}`, {
      params: { include: 'instances,legs,middleware_applications' }, signal,
    })).data,
  });
  // One read per rule the preview names: the mapping set routes would create default sets and groups.
  const ruleReads = useQueries({
    queries: order.map((id) => ({
      queryKey: [...scope('mapping-rule'), id],
      meta: interfaceAccessMeta,
      enabled: open,
      retry: false,
      staleTime: Infinity,
      queryFn: async ({ signal }: { signal: AbortSignal }) => (await api.get<MappingRule>(`/interfaces/mapping-rules/${id}`, { signal })).data,
    })),
  });
  const unlinkedIds = shown?.connections_unlinked.ids ?? [];
  const connections = useInterfaceQuery({
    queryKey: scope('connections'),
    enabled: open && unlinkedIds.length > 0,
    retry: false,
    queryFn: async ({ signal }) => (await api.get<{ items: ConnectionLink[]; withheld?: string | null }>(`/interfaces/${interfaceId}/connection-links`, {
      params: { view: 'usages' }, signal,
    })).data,
  });
  // The applications given, read as the application picker reads them.
  const appIds = command ? [...new Set([command.source_application_id, command.target_application_id, ...command.middleware_application_ids ?? []]
    .filter((id): id is string => !!id))] : [];
  const apps = useQueries({
    queries: appIds.map((id) => ({
      queryKey: [...scope('application'), id],
      meta: interfaceAccessMeta,
      queryFn: async () => (await api.get<ApplicationOption>(`/applications/${id}`)).data,
    })),
  });
  const appName = (id: string) => {
    const found = apps[appIds.indexOf(id)];
    if (found?.isError) return t(`${base}.unknownApplication`);
    return found?.data?.name ?? t('common:status.loading');
  };

  const data = read.data;
  const usages = data?.instances.flatMap((row) =>
    row.usages.map((usage): [string, InstanceUsage] => [instanceLabel(t, row, data.instances), usage]),
  ) ?? [];

  const changeLines = (before: InterfaceRead, asked: Preview['command']) => {
    const line = (field: string, from: string, to: string) => (
      <Typography key={field} sx={textSx}>{t(`${base}.fieldChange`, { field: t(`workspace.interface.fields.${field}`), from, to })}</Typography>
    );
    const notSet = t('common:selects.notSet');
    const held = before.middleware_application_ids ?? [];
    return [
      asked.integration_route_type && asked.integration_route_type !== before.integration_route_type
        && line('routeType', routeTypeLabel(t, before.integration_route_type), routeTypeLabel(t, asked.integration_route_type)),
      asked.source_application_id && asked.source_application_id !== before.source_application_id
        && line('sourceApplication', before.source_application_name || notSet, appName(asked.source_application_id)),
      asked.target_application_id && asked.target_application_id !== before.target_application_id
        && line('targetApplication', before.target_application_name || notSet, appName(asked.target_application_id)),
      asked.middleware_application_ids && [...asked.middleware_application_ids].sort().join() !== [...held].sort().join()
        && line('middlewareApplications', (before.middleware ?? []).map((app) => app.name).join(', ') || notSet,
          asked.middleware_application_ids.map(appName).join(', ') || notSet),
    ];
  };

  const effects = (preview: Preview) => {
    if (!data) return null;
    const zoneSx = { display: 'flex', flexDirection: 'column', gap: 1, opacity: stale ? 0.6 : 1 } as const;
    if (!preview.route_changed) {
      return (
        <Box sx={zoneSx} aria-busy={stale}>
          <Box>{changeLines(data, preview.command)}</Box>
          <Typography sx={textSx}>{t(`${base}.nothingRemoved`)}</Typography>
        </Box>
      );
    }
    const removed = (table: string) => preview.removes.filter((item) => item.table === table).map((item) => item.id);
    const instanceIds = removed('interface_instances');
    const bindingIds = new Set(removed('interface_bindings'));
    const links = removed('interface_connection_links').length;
    const named = usages.filter(([, usage]) => bindingIds.has(usage.id));
    const removedInstances = data.instances.filter((row) => instanceIds.includes(row.id));
    const { count: unlinked, ids } = preview.connections_unlinked;
    const connectionNames = (ids ?? []).flatMap((id) => {
      const found = connections.data?.withheld ? undefined : connections.data?.items.find((link) => link.connection.id === id)?.connection;
      return found && (found.name || found.connection_reference) ? [found.name || found.connection_reference!] : [];
    });
    // What stays: the half-interfaces of the legs replaced, the shared configurations of the bindings removed.
    const kept = [...new Set([
      ...(data.legs as SharingLeg[]).filter((leg) => leg.shared_leg_id && leg.shared_leg_name).map((leg) => t(`${instancesBase}.halfInterface`, { name: leg.shared_leg_name })),
      ...named.filter(([, usage]) => usage.shared_config_id && usage.shared_leg_name).map(([, usage]) => t(`${instancesBase}.sharedConfiguration`, { name: usage.shared_leg_name })),
    ])];
    const route = preview.command.integration_route_type ?? data.integration_route_type;
    const legTypes = route ? ROUTE_LEGS[route] : [];
    const ruleRead = (id: string) => ruleReads[order.indexOf(id)];
    const rules = ruleIds.map((id) => {
      const result = ruleRead(id);
      const rule = result?.isError ? undefined : result?.data;
      if (!rule) return { id, name: t(`${base}.ruleUnnamed`, { number: order.indexOf(id) + 1 }) };
      const leg = data.legs.find((row) => row.id === rule.applies_to_leg_id)?.leg_type;
      return { id, name: leg ? t(`${base}.ruleOfLeg`, { rule: rule.title, leg: legTypeLabel(t, leg) }) : rule.title };
    });
    const rulesNote = ruleIds.some((id) => ruleRead(id)?.isLoading)
      ? <Typography role="status" sx={quietSx}>{t('common:status.loading')}</Typography>
      : ruleIds.some((id) => ruleRead(id)?.isError) && <Typography sx={quietSx}>{t(`${base}.rulesUnreadable`)}</Typography>;
    const others = (count: number) => count > 0 && <li>{t(`${instancesBase}.otherBindings`, { count })}</li>;
    return (
      <Box sx={zoneSx} aria-busy={stale}>
        <Box>{changeLines(data, preview.command)}</Box>
        {instanceIds.length > 0 && (
          <Box>
            <Typography sx={textSx}>{t(`${base}.instancesRemoved`, { count: instanceIds.length })}</Typography>
            <Box component="ul" sx={listSx}>
              {removedInstances.map((row) => <li key={row.id}>{instanceLabel(t, row, data.instances)}</li>)}
              {others(instanceIds.length - removedInstances.length)}
            </Box>
          </Box>
        )}
        {bindingIds.size > 0 && (
          <Box>
            <Typography sx={textSx}>{t(`${base}.bindingsRemoved`, { count: bindingIds.size })}</Typography>
            <Box component="ul" sx={listSx}>
              {named.map(([instance, usage]) => (
                <li key={usage.id}>{t(`${base}.bindingOf`, { instance, binding: usageText(t, usage) })}</li>
              ))}
              {others(bindingIds.size - named.length)}
            </Box>
          </Box>
        )}
        {links > 0 && <Typography sx={textSx}>{t(`${instancesBase}.linksRemoved`, { count: links })}</Typography>}
        {unlinked > 0 && (
          <Box>
            <Typography sx={textSx}>{t(`${base}.connectionsUnlinked`, { count: unlinked })}</Typography>
            {connections.isLoading && <Typography role="status" sx={quietSx}>{t('common:status.loading')}</Typography>}
            {(connections.isError || connections.data?.withheld) && <Typography sx={quietSx}>{t(`${base}.connectionsUnreadable`)}</Typography>}
            {connectionNames.length > 0 && (
              <Box component="ul" sx={listSx}>
                {connectionNames.map((name, index) => <li key={`${name}-${index}`}>{name}</li>)}
                {others(unlinked - connectionNames.length)}
              </Box>
            )}
          </Box>
        )}
        {kept.length > 0 && <Typography sx={textSx}>{t(`${instancesBase}.sharedKept`, { names: kept.join(', ') })}</Typography>}
        <Typography sx={textSx}>{t(`${base}.legsReplaced`, { names: legTypes.map((type) => legTypeLabel(t, type)).join(', ') })}</Typography>
        {rules.length > 0 && (
          <RouteRuleChoices rules={rules} legTypes={legTypes} choices={choices} onChange={setChoices} disabled={change.applying} note={rulesNote || undefined} />
        )}
      </Box>
    );
  };

  const blocker = (item: InterfaceChangeBlocker) => {
    const { code, params } = item;
    if (code === RULES_TO_PLACE) return t(`${base}.rulesToPlace`);
    if (code === 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE') return t(`${instancesBase}.blockers.companiesOutOfScope`);
    if (code === 'INTERFACE_INSTANCE_DUPLICATE_PATH') return t(`${instancesBase}.blockers.duplicatePath`);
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

  // A refusal without blockers in the screen's words; a read of the interface that failed closes the confirmation.
  const errorCode = change.errorCode;
  const error = read.isError ? t('messages.loadInterfaceFailed')
    : !change.error ? null
      : errorCode && GONE.includes(errorCode) ? t(`${base}.removedMeanwhile`)
        : errorCode && !i18n.exists(`errors:${errorCode}`) ? t(`${base}.blockers.other`)
          : change.error;
  const placing = !!shown && !stale && (ruleIds.some((id) => !choices[id]) || ruleLegsKey(legsFor(ruleIds, choices)) !== ruleLegsKey(shown.command.mapping_rule_legs));
  const readingLabels = rulesOf(shown).some((id) => !ruleReads[order.indexOf(id)] || ruleReads[order.indexOf(id)].isPending)
    || connections.isLoading || apps.some((app) => app.isPending);
  const closed = placing || stale || !data || readingLabels;
  const routeChanges = shown ? shown.route_changed : !!command?.integration_route_type;
  const applications = !!(command?.source_application_id || command?.target_application_id);
  const title = t(`${base}.titles.${routeChanges ? 'route'
    : applications && command?.middleware_application_ids ? 'applicationsAndMiddleware' : applications ? 'applications' : 'middleware'}`);
  const windowChange = {
    ...change,
    preview: data ? shown : null,
    loading: change.loading || (open && ((!data && !read.isError) || readingLabels)),
    changed: change.changed || (meanwhile && !change.error),
    error,
    blockers: placing ? [...change.blockers, { code: RULES_TO_PLACE, message: '', params: {} }] : change.blockers,
    confirm: closed ? () => Promise.resolve(undefined) : change.confirm,
    close: () => {
      if (change.applying) return;
      change.close();
      onClose();
    },
  };

  return (
    <InterfaceChangeDialog<Command>
      change={windowChange}
      title={title}
      subtitle={data ? [data.interface_reference, data.name].filter(Boolean).join(' · ') : undefined}
      confirmLabel={title}
      confirmVariant={shown && shown.removes.length > 0 ? 'action-danger' : undefined}
      width={560}
      renderEffects={effects}
      renderBlocker={blocker}
    />
  );
}
