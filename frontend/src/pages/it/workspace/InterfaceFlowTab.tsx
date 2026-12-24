import React from 'react';
import { Alert, Box, Stack, TextField, MenuItem, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useInterfaceQuery } from '../../../auth/useInterfaceQuery';
import api from '../../../api';
import ApplicationSelect from '../../../components/fields/ApplicationSelect';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import { PropertyRow } from '../../../components/design';
import { drawerFieldValueSx, drawerMenuItemSx, drawerSelectSx } from '../../../theme/formSx';
import { legTypeLabel } from '../../../utils/interfaceLegType';
import type { ApplicationOption, InterfaceDetail } from '../components/interface-workspace/types';
import InterfaceDiagram, { ColumnAdd, type DiagramNode, type DiagramOutput } from '../components/interface-flow/InterfaceDiagram';
import FlowDialog from '../components/interface-flow/FlowDialog';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { cardLabels, directJobs, legTransfer, relayBoxes } from '../components/interface-flow/directGroups';
import MessageMark from '../components/interface-flow/MessageMark';
import { getFlow, editor, relayName, messagesOf, type MappingLink, type FlowLeg } from '../components/interface-flow/flow';

type Props = {
  canManage: boolean;
  data: InterfaceDetail | null;
  onPatch: (patch: Partial<InterfaceDetail>) => Promise<void>;
  missingFields?: ReadonlySet<string>;
  onReload?: () => void;
  onMapping?: (link: MappingLink) => void;
};

export default function InterfaceFlowTab(props: Props) {
  const { data, canManage } = props;
  const { t } = useTranslation(['it', 'common']);
  const [dialog, open] = React.useState<{ type: FlowLeg['leg_type']; id?: string; relayBlock?: boolean; next?: string }>();
  // A restored exchange can have several origins or destinations. Its
  // header then has no single application on that side.
  const existing = !!data?.id;
  const flow = useInterfaceQuery({
    queryKey: ['interface-flow', data?.id], queryFn: () => getFlow(data!.id), enabled: existing,
  });
  const graph = flow.data;
  const { data: choices = [], isLoading } = useInterfaceQuery({
    queryKey: ['applications', 'select', 'etl-middleware'],
    enabled: canManage && (!existing || !!dialog),
    queryFn: async () => {
      const filters = JSON.stringify({ etl_enabled: { type: 'equals', filter: true } });
      const res = await api.get<{ items: ApplicationOption[] }>('/applications', { params: { filters, limit: 500, sort: 'name:ASC' } });
      return res.data.items ?? [];
    },
  });
  if (!data) return null;
  if (!existing) return <CreationFields {...props} etlApps={choices} loadingEtlApps={isLoading} />;
  if (flow.isError && !graph) return <Alert severity="error">{t('it:workspace.interface.mapping.errors.loadFailed')}</Alert>;
  if (!graph) return null;
  const legs = graph.legs;
  const byId = new Map(legs.map(l => [l.id, l]));
  const legsOf = (ids: string[]) => ids.map(id => byId.get(id)!);
  const node = (items: FlowLeg[], source: boolean): DiagramNode => {
    const leg = items[0];
    const label = cardLabels(items.map(l => l.flow_label));
    return {
      id: leg.id, name: (source ? leg.source_name : leg.target_name) || t(editor + 'unknown'),
      detail: label ? <TextTooltip cutOnly title={label}>{label}</TextTooltip> : leg.leg_type !== 'direct' && legTypeLabel(t, leg.leg_type),
      onOpen: () => open({ type: leg.leg_type, id: leg.id }),
    };
  };
  const marks = (ids: string[]) => {
    const messages = messagesOf(graph.messages, ids);
    return messages.length > 0 && <MessageMark messages={messages} onOpen={messageId => props.onMapping?.({ messageId })} />;
  };
  const inputs = legs.filter(l => l.leg_type === 'extract').map(l => node([l], true));
  const fed = (id: string) => graph.deliveries.find(item => item.output_leg_id === id)!.input_leg_ids;
  const relays = relayBoxes(legs.filter(l => l.leg_type === 'load')
    .map(l => ({ id: l.id, relay: relayName(t, graph, l), inputs: fed(l.id), job: '', runner: '' })));
  const outputs: DiagramOutput[] = relays.flatMap(ids => legsOf(ids).map(l => ({
    ...node([l], false), box: ids[0], inputs: fed(l.id), route: relayName(t, graph, l), boxActions: marks(ids),
    onRoute: () => open({ type: 'load', id: ids[0], relayBlock: true }),
  })));
  const jobs = directJobs(legs.filter(l => l.leg_type === 'direct').map(legTransfer));
  for (const job of jobs) {
    inputs.push(...job.inputs.map(card => ({ ...node(legsOf(card.ids), true), id: card.key })));
    outputs.push(...job.boxes.flatMap(box => box.outputs.map(card => ({
      ...node(legsOf(card.ids), false), id: card.key, box: box.key, direct: true, inputs: box.inputs,
      route: t('it:enums.routeType.direct'), boxActions: marks(box.ids),
      onRoute: () => open({ type: 'direct', id: box.ids[0] }),
    }))));
  }
  const reread = async () => { props.onReload?.(); await flow.refetch(); };
  // The leg of the window can leave with its change: the window then shows the one that takes over.
  const leg = byId.get(dialog?.id ?? '') ?? byId.get(dialog?.next ?? '');
  const relayBlock = dialog?.relayBlock && leg?.leg_type === 'load';
  return (
    <Stack spacing={1.5}>
      <Typography component="h2" sx={{ fontSize: 14, fontWeight: 500 }}>{t(editor + 'exchanges')}</Typography>
      {!legs.length && <Typography>{t('it:workspace.interface.flow.noLegs')}</Typography>}
      {(!!legs.length || canManage) && <InterfaceDiagram inputs={inputs} outputs={outputs}
        addInput={canManage && <ColumnAdd label={t(editor + 'newInput')} onClick={() => open({ type: 'extract' })} />}
        addOutput={canManage && <ColumnAdd label={t(editor + 'newOutput')} onClick={() => open({ type: 'load' })} />} />}
      {dialog && (leg || !dialog.id) && <FlowDialog type={dialog.type} leg={leg} relayBlock={relayBlock}
        group={legsOf((relayBlock ? relays : jobs.map(job => job.ids)).find(ids => ids.includes(leg?.id ?? '')) ?? [])}
        data={data} graph={graph} choices={choices} canManage={canManage}
        onClose={() => open(undefined)} onApplied={() => { open(undefined); void reread(); }}
        onSaved={async next => {
          if (next) open({ ...dialog, next });
          await reread();
          if (next) open({ ...dialog, id: next });
        }}
        onSelect={id => open({ ...dialog, id })}
        onMapping={link => { open(undefined); props.onMapping?.(link); }} />}
    </Stack>
  );
}

function CreationFields({ data, onPatch, missingFields, canManage, etlApps, loadingEtlApps }:
  Props & { etlApps: ApplicationOption[]; loadingEtlApps: boolean }) {
  const { t } = useTranslation(['it', 'common']);
  const disabled = !canManage;
  const routeOptions = React.useMemo(() => [
    { label: t('it:enums.routeType.direct'), value: 'direct' },
    { label: t('it:enums.routeType.viaMiddleware'), value: 'via_middleware' },
  ], [t]);
  return (
    <Box sx={{ maxWidth: 820 }}>
        <Stack spacing={1.25}>
          <PropertyRow label={t('it:workspace.interface.fields.sourceApplication')} required missing={!!missingFields?.has('source')} valueSx={{ maxWidth: 560 }}>
            <Box data-creation-field="source">
              <ApplicationSelect
                value={data?.source_application_id || null}
                onChange={(value) => void onPatch({ source_application_id: value || '' })}
                hideLabel
                label={t('it:workspace.interface.fields.sourceApplication')}
                textFieldSx={drawerFieldValueSx}
                placeholder={t('it:workspace.interface.fields.selectSource')}
                disabled={disabled}
              />
            </Box>
          </PropertyRow>
          <PropertyRow label={t('it:workspace.interface.fields.targetApplication')} required missing={!!missingFields?.has('target')} valueSx={{ maxWidth: 560 }}>
            <Box data-creation-field="target">
              <ApplicationSelect
                value={data?.target_application_id || null}
                onChange={(value) => void onPatch({ target_application_id: value || '' })}
                hideLabel
                label={t('it:workspace.interface.fields.targetApplication')}
                textFieldSx={drawerFieldValueSx}
                placeholder={t('it:workspace.interface.fields.selectTarget')}
                disabled={disabled}
              />
            </Box>
          </PropertyRow>
          <PropertyRow label={t('it:workspace.interface.fields.routeType')} valueSx={{ maxWidth: 280 }}>
            <TextField
              select
              value={data?.integration_route_type || 'direct'}
              onChange={(event) => {
                const value = event.target.value as 'direct' | 'via_middleware';
                void onPatch({
                  integration_route_type: value,
                  ...(value === 'direct' ? { middleware_application_ids: [] } : {}),
                });
              }}
              variant="standard"
              sx={drawerSelectSx}
              disabled={disabled}
            >
              {routeOptions.map((option) => (
                <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
          </PropertyRow>
          {data?.integration_route_type === 'via_middleware' && (
            <PropertyRow label={t('it:workspace.interface.fields.middlewareApplications')} valueSx={{ maxWidth: 560 }}>
              <MultiChoiceField<(typeof etlApps)[number]>
                size="small"
                options={etlApps}
                value={etlApps.filter((app) => (data?.middleware_application_ids || []).includes(app.id))}
                onChange={(value) => {
                  void onPatch({ middleware_application_ids: value.map((item) => item.id) });
                }}
                getOptionLabel={(option) => option.name}
                getOptionKey={(option) => option.id}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                loading={loadingEtlApps}
                sx={drawerFieldValueSx}
                placeholder={t('it:workspace.interface.fields.addMiddleware')}
                disabled={disabled}
              />
            </PropertyRow>
          )}
        </Stack>
      {data?.legs?.length ? data.legs.filter(l => l.leg_type !== 'transform').map(l => <Typography key={l.id}>{legTypeLabel(t, l.leg_type)}</Typography>)
        : <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t('it:workspace.interface.flow.noLegs')}</Typography>}
    </Box>
  );
}
