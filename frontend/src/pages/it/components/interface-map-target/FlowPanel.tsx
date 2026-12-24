import { Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { routeTypeLabel } from '../../../../utils/interfaceLegType';
import { FlowLines } from './MapFlows';
import type { FlowMapFlow, FlowMapInterface } from './flowMap';
import { mergeFlows } from './targetMap';

/** The panel of a link of the map by flow: its flows, their route and middleware, what they carry, and the way to their instances. */
export default function FlowPanel({ title, intf, flows, names, group, criticality, onSeeInstances }: {
  title: string;
  intf: FlowMapInterface;
  /** The flows the link draws. */
  flows: FlowMapFlow[];
  /** The applications of the map, by id. */
  names: ReadonlyMap<string, string>;
  /** The companies that make the whole group. */
  group?: string[];
  criticality: string;
  onSeeInstances: () => void;
}) {
  const { t } = useTranslation(['it']);
  const navigate = useNavigate();
  const once = (values: string[]) => [...new Set(values.filter(Boolean))];
  const line = (text: string) => <Typography key={text} variant="body2">{text}</Typography>;
  const middleware = once(flows.map((flow) => flow.relay_application_ids.map((id) => names.get(id) ?? '').filter(Boolean).join(' → ')));
  return (
    <Stack spacing={1}>
      {/* The panel names the interface itself, whatever the label choice on the map:
          its code is unique, while two interfaces can share a name. */}
      <Typography variant="h6">{title}</Typography>
      {once(flows.map((flow) => `${names.get(flow.source_application_id)} → ${names.get(flow.target_application_id)}`)).map(line)}
      {intf.name !== title && line(intf.name)}
      <Stack spacing={0.5}>
        {line(t('pages.interfaceMap.criticalityValue', { value: criticality }))}
        {line(t('pages.interfaceMap.route', { value: once(flows.map((flow) => routeTypeLabel(t, flow.route))).join(', ') || '-' }))}
        {middleware.length > 0 && line(t('pages.interfaceMap.middlewareValue', { value: middleware.join(', ') }))}
        <FlowLines intf={intf} flow={mergeFlows(flows)} group={group} />
      </Stack>
      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ pt: 1 }}>
        <Button variant="contained" size="small" onClick={() => navigate(`/it/interfaces/${intf.interface_reference || intf.id}/overview`)}>
          {t('pages.interfaceMap.openInterface')}
        </Button>
        {intf.instance_count > 0 && (
          <Button variant="outlined" size="small" onClick={onSeeInstances}>{t('pages.interfaceMap.seeInstances', { count: intf.instance_count })}</Button>
        )}
      </Stack>
    </Stack>
  );
}
