import React from 'react';
import { Alert, Box, Button, Stack, TextField, MenuItem, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useTranslation } from 'react-i18next';
import { useInterfaceQuery } from '../../../auth/useInterfaceQuery';
import api from '../../../api';
import ApplicationSelect from '../../../components/fields/ApplicationSelect';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import { PropertyRow } from '../../../components/design';
import { drawerFieldValueSx, drawerMenuItemSx, drawerSelectSx } from '../../../theme/formSx';
import { legTypeLabel } from '../../../utils/interfaceLegType';
import type { ApplicationOption, InterfaceDetail, InterfaceLeg } from '../components/interface-workspace/types';
import InterfaceDiagram from '../components/interface-flow/InterfaceDiagram';
import FlowDialog from '../components/interface-flow/FlowDialog';
import { getFlow, editor, relayName, type FlowLeg } from '../components/interface-flow/flow';
import { routeChangeOf } from '../components/interface-changes-route/routeChange';
import RouteChangeDialog from '../components/interface-changes-route/RouteChangeDialog';

type Props = {
  canManage: boolean;
  data: InterfaceDetail | null;
  onPatch: (patch: Partial<InterfaceDetail>) => Promise<void>;
  onReplaceLegs: (legs: InterfaceLeg[]) => Promise<void>;
  missingFields?: ReadonlySet<string>;
  onReload?: () => void;
  onMapping?: (ruleId: string) => void;
};

export default function InterfaceFlowTab(props: Props) {
  const { data, canManage } = props;
  const { t } = useTranslation(['it', 'common']);
  const [dialog, open] = React.useState<{ type: FlowLeg['leg_type']; leg?: FlowLeg; output?: string }>();
  const [command, preview] = React.useState<ReturnType<typeof routeChangeOf>>(null);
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
  const extracts = legs.filter(l => l.leg_type === 'extract');
  const outputs = [...legs.filter(l => l.leg_type === 'load'), ...legs.filter(l => l.leg_type === 'direct')];
  const inputs = [...extracts, ...outputs.filter(l => l.leg_type === 'direct')];
  const node = (leg: FlowLeg, source: boolean) => ({
    id: leg.id, name: (source ? leg.source_name : leg.target_name) || t(editor + 'unknown'),
    detail: [leg.flow_label || (leg.leg_type !== 'direct' && legTypeLabel(t, leg.leg_type)), leg.shared_leg_id && t(editor + 'shared'),
      leg.reused && t(editor + 'reused')].filter(Boolean).join(' · '),
    onOpen: () => open({ type: leg.leg_type, leg }),
  });
  const added = graph.complex_edits && canManage;
  const reload = () => { open(undefined); preview(null); void flow.refetch(); props.onReload?.(); };
  const detached = legs.filter(l => l.leg_type === 'transform' && !graph.deliveries.some(d => d.step_leg_ids.includes(l.id)));
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} alignItems="center">
        <Typography component="h2" sx={{ fontSize: 14, fontWeight: 500, flex: 1 }}>{t(editor + 'exchanges')}</Typography>
        {added && <>
          <Button variant="action" startIcon={<AddIcon />} onClick={() => open({ type: 'extract' })}>{t(editor + 'input')}</Button>
          <Button variant="action" startIcon={<AddIcon />} onClick={() => open({ type: extracts.length ? 'load' : 'direct' })}>{t(editor + 'output')}</Button>
        </>}
      </Stack>
      {legs.length ? <InterfaceDiagram inputs={inputs.map(l => node(l, true))} outputs={outputs.map(l => {
        const d = graph.deliveries.find(item => item.output_leg_id === l.id)!;
        const steps = d.step_leg_ids.map(id => legs.find(item => item.id === id)!);
        const first = steps[0];
        return {
          ...node(l, false), inputs: d.input_leg_ids, route: relayName(t, graph, l), direct: l.leg_type === 'direct',
          steps: [...steps.map(s => s.flow_label || s.job_name || legTypeLabel(t, s.leg_type)),
            !d.sources_confirmed && t(editor + 'unknownInputs')].filter(Boolean).join(' · '),
          onRoute: first ? () => open({ type: 'transform', leg: first }) : node(l, false).onOpen,
        };
      })} /> : <Typography>{t('it:workspace.interface.flow.noLegs')}</Typography>}
      {detached.length > 0 && <Stack direction="row">{detached.map(leg => (
        <Button key={leg.id} variant="action" onClick={() => open({ type: leg.leg_type, leg })}>
          {leg.flow_label || legTypeLabel(t, leg.leg_type)}
        </Button>
      ))}</Stack>}
      {dialog && <FlowDialog key={dialog.leg?.id || dialog.type} {...dialog} data={data} graph={graph} choices={choices} canManage={canManage}
        onClose={() => open(undefined)} onApplied={reload} onSpec={props.onReplaceLegs}
        onRoute={patch => preview(routeChangeOf(data.id, patch))}
        onStep={(output, leg) => open({ type: 'transform', output, leg })}
        onMapping={rule => { open(undefined); props.onMapping?.(rule); }} />}
      {command && <RouteChangeDialog command={command} onClose={() => preview(null)} onApplied={reload} />}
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
      {data?.legs?.length ? data.legs.map(l => <Typography key={l.id}>{legTypeLabel(t, l.leg_type)}</Typography>)
        : <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>{t('it:workspace.interface.flow.noLegs')}</Typography>}
    </Box>
  );
}
