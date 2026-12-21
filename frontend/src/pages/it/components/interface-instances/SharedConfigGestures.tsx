import React from 'react';
import { Box, Button, List, ListItemButton, ListItemText, ListSubheader, MenuItem, Stack, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import type {
  EnvironmentGap, InterfaceBindingValues, InterfaceChangeBlocker, InterfaceSharingChangePreview, InterfaceSharingCommand,
} from '../../../../api/endpoints/interfaceChanges';
import { KanapDialog } from '../../../../components/design';
import InterfaceChangeDialog from '../../../../components/interface-changes/InterfaceChangeDialog';
import { useInterfaceChange } from '../../../../components/interface-changes/useInterfaceChange';
import useItOpsEnumOptions from '../../../../hooks/useItOpsEnumOptions';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { getRoleLabel } from '../../../../utils/interfaceBindingLabels';
import SharingScope, { gateOnScope, lineSx, listSx, ScopeList, useScopeReads, type ScopeReads } from '../interface-sharing/SharingScope';
import { SHARED_LEGS_KEY, useSharingWords } from '../interface-sharing/sharedLegs';
import { LEG_INVENTORY_KEY } from '../leg-inventory/ConfigurationDeletion';
import BindingValuesFields from './BindingValuesFields';
import DeploymentPairFields, { LEG_CHOICES_KEY, useLegChoices } from './DeploymentPairFields';
import type { InterfaceLegRow } from './types';
import { deploymentText, gapKeys, instanceLabel, instanceTitle, usageEnds, usageText } from './labels';
import SharedConfigLinks, { useBindingLinks } from './SharedConfigLinks';
import type { BindingEnd, BindingEnds, InstanceUsage, InterfaceInstanceRow, InterfaceInstancesRead, LegDeploymentChoices } from './types';
import { drawerMenuItemSx } from '../../../../theme/formSx';

type Cell = { instance: InterfaceInstanceRow; leg: InterfaceLegRow; usage: InstanceUsage | null };
type Field = keyof InterfaceBindingValues;
type Gesture = 'promote' | 'attach' | 'detach' | 'edit' | 'link';
/** A shared configuration a cell may use, as `binding-deployments` lists it with a cell's context. */
type ConfigurationChoice = {
  id: string; shared_leg_id: string; requires_definition: boolean; status: string;
  source_instance_id: string; target_instance_id: string; source_environment: string; target_environment: string;
  usage_count: number; interface_instance_count: number; interface_count: number; environments: string[];
};
type Choices = LegDeploymentChoices & { configurations: ConfigurationChoice[] };

const base = 'workspace.interface.instances';
const own = `${base}.sharedConfig`;
const headSx = { fontSize: 13, fontWeight: 500, mb: 0.5 } as const;
const noteSx = { fontSize: 12, color: 'kanap.text.secondary' } as const;
/** The technical values of a binding, by their label in the binding fields. */
const FIELDS: Record<string, string> = {
  source_endpoint: 'sourceEndpoint', target_endpoint: 'targetEndpoint', authentication_mode: 'authMode', trigger_details: 'triggerDetails',
  env_job_name: 'jobNameOverride', monitoring_url: 'monitoringUrl', env_notes: 'notes', status: 'status', integration_tool_application_id: 'integrationTool',
};
/** Refusals saying that what the gesture names is gone: the window says it changed meanwhile and the interface is read again. */
const GONE = ['INTERFACE_NOT_FOUND', 'INTERFACE_LEG_NOT_FOUND', 'INTERFACE_INSTANCE_NOT_FOUND', 'INTERFACE_BINDING_NOT_FOUND', 'INTERFACE_SHARED_LEG_NOT_FOUND',
  'INTERFACE_SHARED_CONFIG_NOT_FOUND', 'INTERFACE_CONNECTION_LINK_NOT_FOUND', 'INTERFACE_BINDING_DEPLOYMENT_NOT_FOUND'];
/** Refusals of a value the person chose that no longer exists. */
const CHOICE_GONE: Record<string, string> = { INTERFACE_CONNECTION_NOT_FOUND: 'links.connectionGone', INTERFACE_INTEGRATION_TOOL_NOT_FOUND: 'toolGone' };
/** The screen's own refusal: the configuration chosen for an empty cell is no longer offered. */
const CONFIGURATION_GONE = 'CONFIGURATION_GONE';
const OWN_BLOCKERS = ['INTERFACE_SHARING_BINDING_SHARED', 'INTERFACE_SHARING_BINDING_PRIVATE', 'INTERFACE_SHARING_OTHER_DEFINITION',
  'INTERFACE_SHARING_CONFIGURATION_APPLICATION', 'INTERFACE_SHARED_LINK_TAKEN', 'INTERFACE_SHARING_LINK_PRIVATE'];

/** A binding can have changed deployments or its leg's definition since the editor opened.
 * Name this preview from a single fresh read, including the order of its unnamed instances. */
function usePromotion(preview: InterfaceSharingChangePreview | null) {
  const instance = preview?.scope.interface_instances[0];
  const query = useQuery({
    queryKey: ['interface-binding-promotion', instance?.interface_id, preview?.fingerprint],
    enabled: !!instance, staleTime: 0, gcTime: 0, retry: false,
    queryFn: async ({ signal }) => (await api.get<InterfaceInstancesRead>(`/interfaces/${instance!.interface_id}`, {
      params: { include: 'instances,legs' }, signal,
    })).data,
  });
  const data = query.data;
  const row = data?.instances.find((item) => item.id === instance?.id);
  const bindingId = preview?.command.operation === 'promote_binding' ? preview.command.interface_binding_id : null;
  const usage = row?.usages.find((item) => item.id === bindingId);
  const leg: InterfaceLegRow | undefined = data?.legs.find((item) => item.id === usage?.interface_leg_id);
  const cell = data && row && usage && !usage.shared_config_id && leg?.shared_leg_name ? { data, instance: row, usage, leg } : null;
  const state: ScopeReads = !preview ? 'ready' : query.isFetching ? 'pending' : query.isError || !cell ? 'failed' : 'ready';
  return { state, cell: state === 'ready' ? cell : null };
}

/** The shared configurations a cell may use, every environment read: a choice is never made on a stale read. */
function useConfigurationChoices(interfaceId: string | undefined, cell: Cell | null) {
  const query = useQuery({
    // The key of the cell's deployments with every environment: a write of the interface reads both again.
    queryKey: [LEG_CHOICES_KEY, interfaceId, cell?.leg.id ?? null, cell?.instance.environment ?? '', cell?.instance.id ?? null, true],
    queryFn: async ({ signal }) => (await api.get<Choices>(`/interfaces/${interfaceId}/binding-deployments`, {
      params: { interface_leg_id: cell!.leg.id, environment: cell!.instance.environment, interface_instance_id: cell!.instance.id,
        source_environment: 'all', target_environment: 'all' },
      signal,
    })).data,
    enabled: !!interfaceId && !!cell,
    staleTime: 0,
    gcTime: 0,
  });
  return { query, configurations: (query.data?.configurations ?? []).filter((row) => !row.requires_definition) };
}

/** The offer of a cell of a half-interface: the gesture, or in one line why there is none. */
function UseEntry({ interfaceId, cell, disabled, onOpen }: { interfaceId: string; cell: Cell; disabled: boolean; onOpen: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  const { query, configurations } = useConfigurationChoices(interfaceId, cell);
  if (query.isError) return <Typography role="alert" sx={{ ...noteSx, color: 'kanap.danger' }}>{t(`${own}.choicesFailed`)}</Typography>;
  if (query.data && !configurations.length) return <Typography sx={noteSx}>{t(`${own}.none`)}</Typography>;
  return <Button variant="action" disabled={disabled || !query.data} onClick={onOpen}>{t(`${own}.use`)}</Button>;
}

/** The shared configuration of a cell edited for every binding that uses it: its values, and its two deployments. */
function ConfigEditor({ interfaceId, cell, roleLabel, title, subtitle, saving, onSubmit, onClose }: {
  interfaceId: string; cell: Cell; roleLabel: (role: string) => string; title: string; subtitle: string; saving: boolean;
  onSubmit: (command: InterfaceSharingCommand, ends: BindingEnd[]) => void; onClose: () => void;
}) {
  const words = useSharingWords();
  const usage = cell.usage!;
  const stored = usageEnds(usage);
  const [ends, setEnds] = React.useState<BindingEnds>(stored);
  const [changes, setChanges] = React.useState<Partial<Record<Field, string>>>({});
  const choices = useLegChoices(interfaceId, cell.leg.id, cell.instance.environment, cell.instance.id);
  const value = (field: Field) => changes[field] ?? usage[field] ?? '';
  const values = Object.fromEntries(Object.entries(changes)
    .filter(([field, next]) => (next || null) !== (usage[field as Field] ?? null)).map(([field, next]) => [field, next || null]));
  const moved = (['source', 'target'] as const).filter((side) => ends[side] && ends[side]!.id !== stored[side]?.id);
  const relays = [...(cell.leg.from_role === 'middleware' ? choices.query.data?.source ?? [] : []), ...(cell.leg.to_role === 'middleware' ? choices.query.data?.target ?? [] : [])];
  const tools = new Map(relays.map((end) => [end.application_id, end.application_name ?? '']));
  if (usage.integration_tool_application_id && !tools.has(usage.integration_tool_application_id)) {
    tools.set(usage.integration_tool_application_id, usage.integration_tool_application_name ?? '');
  }
  const submit = () => onSubmit({
    operation: 'update_shared_config', shared_config_id: usage.shared_config_id!, ...values,
    ...Object.fromEntries(moved.map((side) => [`${side}_instance_id`, ends[side]!.id])),
  }, moved.map((side) => ends[side]!));
  return (
    <KanapDialog open title={title} subtitle={subtitle} onClose={() => { if (!saving) onClose(); }} disableEscapeKeyDown={saving}
      onSave={submit} saveLabel={words.t('common:buttons.continue')} saveDisabled={!moved.length && !Object.keys(values).length}>
      <Stack spacing={1.5}>
        <DeploymentPairFields choices={choices} leg={cell.leg} environment={cell.instance.environment} value={ends} onChange={setEnds} roleLabel={roleLabel} />
        <BindingValuesFields held={usage} value={value} jobName={cell.leg.job_name} tools={[...tools].map(([id, name]) => ({ id, name }))}
          onChange={(field, next) => setChanges((prev) => ({ ...prev, [field]: next }))} />
      </Stack>
    </KanapDialog>
  );
}

/**
 * The gestures on the shared configuration of a cell whose leg is a half-interface: a private or empty
 * cell uses a configuration chosen among the compatible ones (its instance's environment first), after a
 * comparison of what it replaces; a shared cell is made independent, or its configuration edited for
 * all, and its network links added or removed. Each goes through its preview and confirmation; the
 * window names what the preview gives by ids, from the reads. After a write the interface, the sharing
 * reads and the cell's choices are read again (`onChanged`; `closeCell` once the cell itself changed).
 */
export function useSharedConfigGestures(data: InterfaceInstancesRead | undefined, pathBlockers: Record<string, string>,
  onChanged: (closeCell: boolean) => void) {
  const words = useSharingWords();
  const { t } = words;
  const { labelFor } = useItOpsEnumOptions();
  const queryClient = useQueryClient();
  const [choosing, setChoosing] = React.useState<Cell | null>(null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<Cell | null>(null);
  const [target, setTarget] = React.useState<{ gesture: Gesture; cell: Cell; name?: string; ends?: BindingEnd[] } | null>(null);
  const change = useInterfaceChange<InterfaceSharingCommand>(() => {
    void queryClient.invalidateQueries({ queryKey: [SHARED_LEGS_KEY] });
    if (target?.gesture === 'promote') void queryClient.invalidateQueries({ queryKey: [LEG_INVENTORY_KEY] });
    setChoosing(null);
    setEditing(null);
    onChanged(target?.gesture !== 'link');
  });
  const choices = useConfigurationChoices(data?.id, choosing);
  const command = change.preview?.command;
  // An empty cell takes the status of the configuration chosen: read again with the preview, it must still be offered.
  const chosenId = target?.gesture === 'attach' && !target.cell.usage && command?.operation === 'attach_binding' ? command.shared_config_id : null;
  const choiceGone = !!chosenId && !choices.query.isFetching && !!choices.query.data && !choices.configurations.some((row) => row.id === chosenId);
  const gone = change.open && !!change.errorCode && GONE.includes(change.errorCode);
  const promoting = target?.gesture === 'promote';
  const refused = promoting && change.open && (change.changed || !!change.error || change.blockers.length > 0);
  const refusedPreview = refused ? change.preview?.fingerprint : null;
  const changed = React.useRef(onChanged);
  React.useEffect(() => { changed.current = onChanged; });
  React.useEffect(() => {
    if (!gone && !refused) return;
    void queryClient.invalidateQueries({ queryKey: [SHARED_LEGS_KEY] });
    changed.current(refused);
  }, [gone, refused, refusedPreview, queryClient]);
  // A configuration gone from the choices: the interface is read again, once per preview.
  const missed = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!choiceGone || missed.current === chosenId) return;
    missed.current = chosenId;
    changed.current(false);
  }, [choiceGone, chosenId]);
  // A refusal in the screen's words: what changed meanwhile, a choice gone, else the common sentence; never the server's text.
  const errorText = !change.errorCode ? change.error : GONE.includes(change.errorCode) ? t(`it:${base}.changedMeanwhile`)
    : promoting && ['MODULE_RIGHT_REQUIRED', 'BUSINESS_CONTRIBUTOR_NO_ACCESS', 'BUSINESS_CONTRIBUTOR_SCOPE'].includes(change.errorCode)
      ? t(`it:${own}.promote.refused`)
    : CHOICE_GONE[change.errorCode] ? t(`it:${own}.${CHOICE_GONE[change.errorCode]}`) : t('it:components.interfaceChanges.failed');
  // Its confirmation waits for the reads that name the preview: the scope, the configuration chosen.
  const scopeReads = useScopeReads(data?.id ?? '', target?.cell.leg.shared_leg_id ?? null, !!target && target.gesture !== 'attach' && !promoting);
  const promotion = usePromotion(promoting && change.open && !errorText && !change.blockers.length ? change.preview : null);
  const scoped = gateOnScope({ ...change, error: errorText, preview: promoting && errorText ? null : change.preview },
    promoting ? promotion.state : scopeReads.state);
  const shownChange = !chosenId || !change.preview ? scoped
    : choiceGone ? { ...scoped, blockers: [...scoped.blockers, { code: CONFIGURATION_GONE, message: '', params: {} }] }
      : choices.query.isError ? { ...scoped, blockers: [...scoped.blockers, { code: 'CONFIGURATIONS_UNREAD', message: '', params: {} }] }
        : choices.query.isFetching || !choices.query.data ? { ...scoped, loading: true } : scoped;
  const attached = target?.gesture === 'attach' && target.cell.usage ? change.preview?.losses[0] : undefined;
  // A link preview names the chosen connection outside the list that granted the read.
  const forgetLink = React.useCallback(() => {
    if (target?.gesture !== 'link') return;
    setTarget(null);
    change.close();
  }, [target, change.close]);
  React.useLayoutEffect(() => { if (!data) forgetLink(); }, [data, forgetLink]);
  const privateLinks = useBindingLinks(attached?.connection_ids?.length ? target!.cell.usage!.id : null);
  const instances = data?.instances ?? [];
  const current = { id: data?.id ?? '', interface_reference: data?.interface_reference ?? null, name: data?.name ?? '' };
  const roleLabel = (role: string) => getRoleLabel(t, role, data?.source_application_name, data?.target_application_name);
  const cellName = (cell: Cell, all = instances) => `${legTypeLabel(t, cell.leg.leg_type)} · ${instanceLabel(t, cell.instance, all)}`;

  // Every deployment the reads name: the usages, the cell's choices, those just chosen in the editor.
  const ends = new Map<string, BindingEnd>();
  for (const usage of instances.flatMap((row) => row.usages)) {
    for (const end of Object.values(usageEnds(usage))) if (end) ends.set(end.id, end);
  }
  for (const end of [...choices.query.data?.source ?? [], ...choices.query.data?.target ?? [], ...target?.ends ?? []]) ends.set(end.id, end);
  const tools = new Map([...ends.values()].map((end) => [end.application_id, end.application_name ?? '']));
  for (const usage of instances.flatMap((row) => row.usages)) {
    if (usage.integration_tool_application_id) tools.set(usage.integration_tool_application_id, usage.integration_tool_application_name ?? '');
  }
  const endText = (id: string) => (ends.has(id) ? deploymentText(t, ends.get(id)!.application_name, ends.get(id)!) : t(`it:${own}.otherDeployment`));
  const valueText = (field: string, value: string | null) => {
    if (!value) return t('common:selects.notSet');
    if (field === 'status') return labelFor('lifecycleStatus', value) || value;
    if (field === 'authentication_mode') return labelFor('interfaceAuthMode', value) || value;
    if (field === 'integration_tool_application_id') return tools.get(value) || t(`it:${own}.otherApplication`);
    return field.endsWith('_instance_id') ? endText(value) : value;
  };
  const fieldText = (field: string, leg: InterfaceLegRow) => (field === 'source_instance_id' ? roleLabel(leg.from_role)
    : field === 'target_instance_id' ? roleLabel(leg.to_role) : t(`it:workspace.interface.bindings.${FIELDS[field] ?? field}`));
  /** "Field: value of the binding → value of the configuration", once per field. */
  const differences = (rows: InterfaceSharingChangePreview['differences'], leg: InterfaceLegRow) => (
    <Box component="ul" sx={listSx}>
      {rows.filter((row, index) => row.table === 'interface_bindings' && rows.findIndex((other) => other.field === row.field) === index).map((row) => (
        <li key={row.field}>{words.text('change', { field: fieldText(row.field, leg), before: valueText(row.field, row.before), after: valueText(row.field, row.after) })}</li>
      ))}
    </Box>
  );
  const gapLines = (gaps: EnvironmentGap[], attachment: string) => gaps.flatMap((gap) => gapKeys(gap.after ?? gap.before!, attachment)
    .map((key) => t(`it:${own}.gapLine`, { change: t(`it:${base}.gaps.${gap.change}`), gap: t(`it:components.interfacePath.gaps.${key}`) })));
  const lifecycle = (instance: InterfaceInstanceRow) => t(`it:${own}.lifecycleKept`, {
    name: instanceLabel(t, instance, instances), lifecycle: labelFor('lifecycleStatus', instance.lifecycle) || instance.lifecycle });

  const start = (gesture: Gesture, cell: Cell, next: InterfaceSharingCommand, extra: { name?: string; ends?: BindingEnd[] } = {}) => {
    setTarget({ gesture, cell, ...extra });
    // The choices an empty cell's status is read from are read again with its preview.
    missed.current = null;
    if (gesture === 'attach' && !cell.usage) void queryClient.invalidateQueries({ queryKey: [LEG_CHOICES_KEY, data?.id, cell.leg.id] });
    change.requestPreview(next);
  };

  const effects = (preview: InterfaceSharingChangePreview) => {
    if (!target) return null;
    const { cell } = target;
    const scopeOf = (scope: InterfaceSharingChangePreview['scope'], detail?: (id: string) => string | null) => (
      <SharingScope scope={scope} current={current} sharedLegId={cell.leg.shared_leg_id ?? null} empty={t(`it:${own}.detach.unused`)} detail={detail} />
    );
    if (target.gesture === 'promote') {
      if (!promotion.cell) return null;
      const { data: fresh, instance, leg, usage } = promotion.cell;
      const count = preview.updates.filter((item) => item.table === 'interface_connection_links').length;
      const name = instanceTitle(t, instance, fresh.instances);
      return (
        <Stack spacing={1}>
          <Typography sx={lineSx}>{t(`it:${own}.promote.keeps`, { name: leg.shared_leg_name })}</Typography>
          <Typography sx={lineSx}>{usageText(t, usage)}</Typography>
          <Typography sx={lineSx}>{t(`it:${own}.promote.links`, { count })}</Typography>
          <ScopeList empty="" groups={[{ id: fresh.id, label: words.interfaceLabel(fresh), instances: [words.instanceLabel(name, instance.environment)] }]} />
        </Stack>
      );
    }
    if (target.gesture === 'attach') {
      const rows = preview.differences.filter((row) => row.table === 'interface_bindings');
      const loss = preview.losses[0];
      const chosen = preview.command.operation === 'attach_binding' ? choices.configurations.find((row) => row.id === (preview.command as { shared_config_id: string }).shared_config_id) : undefined;
      const lost = (privateLinks.data?.items ?? []).filter((link) => loss?.connection_ids?.includes(link.connection_id)).map((link) => link.connection.name);
      return (
        <Stack spacing={1}>
          {!cell.usage ? chosen && <Typography sx={lineSx}>{t(`it:${own}.attach.takes`, { status: valueText('status', chosen.status) })}</Typography>
            : rows.length ? <Box><Typography sx={lineSx}>{t(`it:${own}.attach.compared`)}</Typography>{differences(rows, cell.leg)}</Box>
              : <Typography sx={lineSx}>{t(`it:${own}.attach.same`)}</Typography>}
          {!!loss?.fields.length && <Typography sx={lineSx}>{t(`it:${own}.attach.lost`, { fields: loss.fields.map((field) => fieldText(field, cell.leg)).join(', ') })}</Typography>}
          {!!loss?.connection_count && (
            <Typography sx={lineSx}>
              {lost.length === loss.connection_count ? t(`it:${own}.attach.linksLostNamed`, { count: lost.length, names: lost.join(', ') })
                : t(`it:${own}.attach.linksLost`, { count: loss.connection_count })}
            </Typography>
          )}
          {(!cell.usage || rows.some((row) => row.field === 'status')) && <Typography sx={lineSx}>{lifecycle(cell.instance)}</Typography>}
        </Stack>
      );
    }
    if (target.gesture === 'detach') {
      const others = preview.scope.interface_instances.filter((row) => row.id !== cell.instance.id);
      const links = preview.creates.filter((item) => item.table === 'interface_connection_links').length;
      return (
        <Stack spacing={1}>
          <Typography sx={lineSx}>{t(`it:${own}.detach.keeps`)}</Typography>
          {links > 0 && <Typography sx={lineSx}>{t(`it:${own}.detach.links`, { count: links })}</Typography>}
          <Box>
            <Typography sx={headSx}>{t(`it:${own}.detach.stays`)}</Typography>
            {scopeOf({ ...preview.scope, interface_instances: others, interface_ids: preview.scope.interface_ids.filter((id) => others.some((row) => row.interface_id === id)) })}
          </Box>
        </Stack>
      );
    }
    const environmentOf = (id: string) => preview.scope.interface_instances.find((row) => row.id === id)?.environment ?? '';
    const gapsOf = (id: string) => gapLines(preview.gaps.find((row) => row.interface_instance_id === id)?.gaps ?? [], environmentOf(id)).join(' · ') || null;
    return (
      <Stack spacing={1.5}>
        {target.gesture === 'edit' ? differences(preview.differences, cell.leg)
          : <Typography sx={lineSx}>{t(`it:${own}.links.${preview.command.operation === 'create_shared_link' ? 'adds' : 'removes'}`, { name: target.name })}</Typography>}
        {preview.links_to_check.length > 0 && <Typography sx={lineSx}>{t(`it:${own}.edit.linksToCheck`, { count: preview.links_to_check.length })}</Typography>}
        <Box>
          <Typography sx={headSx}>{words.text('edit.scope')}</Typography>
          {scopeOf(preview.scope, gapsOf)}
        </Box>
      </Stack>
    );
  };
  const gaps = (preview: InterfaceSharingChangePreview) => {
    const lines = target?.gesture === 'attach' ? preview.gaps.flatMap((row) => gapLines(row.gaps, target.cell.instance.environment)) : [];
    return lines.length ? <Box component="ul" sx={listSx}>{lines.map((line) => <li key={line}>{line}</li>)}</Box> : null;
  };
  const blocker = ({ code, params, message }: InterfaceChangeBlocker) => {
    if (pathBlockers[code]) return t(`it:${base}.blockers.${pathBlockers[code]}`);
    if (OWN_BLOCKERS.includes(code)) return t(`it:${own}.blockers.${code}`);
    if (code === CONFIGURATION_GONE) return t(`it:${base}.changedMeanwhile`);
    if (code === 'CONFIGURATIONS_UNREAD') return t(`it:${own}.choicesFailed`);
    if (code === 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE') return t(`it:${base}.blockers.companiesOutOfScope`);
    if (code === 'INTERFACE_INSTANCE_DUPLICATE_PATH') return t(`it:${base}.blockers.duplicatePath`);
    if (code === 'INTERFACE_BINDING_TAKEN') return t(`it:${base}.blockers.bindingTakenHere`);
    if (code === 'INTERFACE_BINDING_DEPLOYMENT_OUT_OF_RULE') {
      return typeof params.companies === 'string' ? t(`it:${base}.blockers.deploymentOutOfRuleUnnamed`, { companies: params.companies }) : t(`it:${own}.blockers.outOfRule`);
    }
    return words.blocker({ code, params, message }) ?? t('it:components.interfaceChanges.failed');
  };

  const menuItems = (cell: Cell, close: () => void) => {
    const usage = cell.usage;
    if (!usage?.shared_config_id) return [];
    return [
      <MenuItem sx={drawerMenuItemSx} key="edit" onClick={() => { close(); setEditing(cell); }}>{words.text('actions.editForAll')}</MenuItem>,
      <MenuItem sx={drawerMenuItemSx} key="detach" onClick={() => { close(); start('detach', cell, { operation: 'detach_binding', interface_binding_id: usage.id }); }}>
        {t(`it:${own}.makeIndependent`)}
      </MenuItem>,
    ];
  };
  /** `saving`: the cell's own write runs, nothing else starts. */
  const bindingExtras = (cell: Cell, saving: boolean) => {
    const usage = cell.usage;
    const configId = usage?.shared_config_id;
    return {
      extraActions: data && cell.leg.shared_leg_id && !configId ? (dirty: boolean, linking: boolean) => (
        <Stack spacing={0.75}>
          <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
            <UseEntry interfaceId={data.id} cell={cell} disabled={saving || dirty || linking} onOpen={() => { setSelected(null); setChoosing(cell); }} />
            {usage && (
              <Button variant="action" disabled={saving || dirty || linking}
                onClick={() => start('promote', cell, { operation: 'promote_binding', interface_binding_id: usage.id })}>
                {t(`it:${own}.promote.title`)}
              </Button>
            )}
          </Stack>
          {dirty && <Typography sx={noteSx}>{t(`it:${own}.promote.saveFirst`)}</Typography>}
        </Stack>
      ) : undefined,
      extraContent: usage && configId ? (
        <SharedConfigLinks bindingId={usage.id} onAccessLost={forgetLink}
          onAdd={(option) => start('link', cell, { operation: 'create_shared_link', shared_config_id: configId, connection_id: option.id }, { name: option.name })}
          onRemove={(link) => start('link', cell, { operation: 'delete_shared_link', interface_connection_link_id: link.id }, { name: link.connection.name })} />
      ) : undefined,
    };
  };

  const env = choosing?.instance.environment ?? '';
  const here = choices.configurations.filter((row) => row.source_environment === env && row.target_environment === env);
  const groups = [
    { key: 'here', label: t(`it:${own}.inEnvironment`, { environment: environmentLabel(t, env) }), rows: here },
    { key: 'others', label: t(`it:${own}.otherEnvironments`), rows: choices.configurations.filter((row) => !here.includes(row)) },
  ].filter((group) => group.rows.length > 0);
  const chosen = choices.configurations.find((row) => row.id === selected);
  const detail = (row: ConfigurationChoice) => [valueText('status', row.status), words.text('interfaceCount', { count: row.interface_count }),
    words.text('instanceCount', { count: row.interface_instance_count }),
    row.environments.length ? t(`it:${own}.usedIn`, { environments: row.environments.map((value) => environmentLabel(t, value)).join(', ') }) : null,
  ].filter(Boolean).join(' · ');
  const attach = (cell: Cell, id: string): InterfaceSharingCommand => (cell.usage
    ? { operation: 'attach_binding', shared_config_id: id, interface_binding_id: cell.usage.id }
    : { operation: 'attach_binding', shared_config_id: id, interface_instance_id: cell.instance.id, interface_leg_id: cell.leg.id });
  const operation = command?.operation;
  const title = promoting ? t(`it:${own}.promote.title`) : target?.gesture === 'attach' ? t(`it:${own}.use`) : target?.gesture === 'detach' ? t(`it:${own}.makeIndependent`)
    : target?.gesture === 'edit' ? words.text('edit.title') : t(`it:${own}.links.${operation === 'create_shared_link' ? 'addTitle' : 'removeTitle'}`);
  const confirmLabel = promoting ? words.text('share.confirm') : target?.gesture === 'attach' ? t(`it:${own}.attach.${target.cell.usage ? 'replace' : 'confirm'}`)
    : target?.gesture === 'detach' ? t(`it:${own}.makeIndependent`) : target?.gesture === 'edit' ? words.text('edit.confirm')
      : t(operation === 'create_shared_link' ? 'common:buttons.add' : 'common:buttons.remove');
  const configName = (cell: Cell) => t(`it:${base}.sharedConfiguration`, { name: cell.usage?.shared_leg_name ?? '' });

  const dialogs = (
    <>
      {choosing && (
        <KanapDialog open title={t(`it:${own}.use`)} subtitle={cellName(choosing)} onClose={() => { if (!change.applying) setChoosing(null); }}
          disableEscapeKeyDown={change.applying} onSave={() => { if (chosen) start('attach', choosing, attach(choosing, chosen.id)); }}
          saveLabel={t('common:buttons.continue')} saveDisabled={!chosen || choices.query.isFetching}>
          {choices.query.isError ? <Typography role="alert" sx={{ ...lineSx, color: 'kanap.danger' }}>{t(`it:${own}.choicesFailed`)}</Typography>
            : !choices.query.data ? <Typography role="status" sx={{ ...lineSx, color: 'kanap.text.secondary' }}>{t('common:status.loading')}</Typography>
              : !groups.length ? <Typography sx={lineSx}>{t(`it:${own}.none`)}</Typography>
                : (
                  <List dense disablePadding>
                    {groups.flatMap((group) => [
                      <ListSubheader key={group.key} disableSticky sx={{ lineHeight: '28px', px: 1 }}>{group.label}</ListSubheader>,
                      ...group.rows.map((row) => (
                        <ListItemButton key={row.id} selected={selected === row.id} onClick={() => setSelected(row.id)} sx={{ borderRadius: 1 }}>
                          <ListItemText primary={`${endText(row.source_instance_id)} → ${endText(row.target_instance_id)}`} secondary={detail(row)} />
                        </ListItemButton>
                      )),
                    ])}
                  </List>
                )}
        </KanapDialog>
      )}
      {editing && data && (
        <ConfigEditor interfaceId={data.id} cell={editing} roleLabel={roleLabel} title={words.text('edit.title')} subtitle={configName(editing)}
          saving={change.applying} onClose={() => setEditing(null)} onSubmit={(next, chosenEnds) => start('edit', editing, next, { ends: chosenEnds })} />
      )}
      {target && (
        <InterfaceChangeDialog<InterfaceSharingCommand>
          change={shownChange}
          title={title}
          subtitle={!promoting ? cellName(target.cell) : promotion.cell ? cellName(promotion.cell, promotion.cell.data.instances) : undefined}
          confirmLabel={confirmLabel}
          confirmVariant={operation === 'delete_shared_link' ? 'action-danger' : undefined}
          renderEffects={effects}
          renderGaps={gaps}
          renderBlocker={blocker}
        />
      )}
    </>
  );

  return { menuItems, bindingExtras, dialogs };
}
