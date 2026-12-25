import { Button, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { routeTypeLabel } from '../../../../utils/interfaceLegType';
import { InterfaceContents } from './MapJobs';
import type { FlowMapInterface } from './flowMap';

/** The panel of a link of the map by flow, whose interface is highlighted whole: its flows, their route and middleware, its messages and its jobs, and the way to its instances. */
export default function FlowPanel({ title, intf, names, group, criticality, onSeeInstances, onOpenJob }: {
  title: string;
  intf: FlowMapInterface;
  /** The applications of the map, by id. */
  names: ReadonlyMap<string, string>;
  /** The companies that make the whole group. */
  group?: string[];
  criticality: string;
  onSeeInstances: () => void;
  onOpenJob: (job: string) => void;
}) {
  const { t } = useTranslation(['it']);
  const navigate = useNavigate();
  const once = (values: string[]) => [...new Set(values.filter(Boolean))];
  const line = (text: string) => <Typography key={text} variant="body2">{text}</Typography>;
  const { flows } = intf;
  // The sources that serve the same applications share a line.
  const targets = new Map<string, string>();
  for (const source of once(flows.map((flow) => names.get(flow.source_application_id) ?? ''))) {
    const served = once(flows.filter((flow) => names.get(flow.source_application_id) === source).map((flow) => names.get(flow.target_application_id) ?? '')).join(', ');
    targets.set(served, [targets.get(served), source].filter(Boolean).join(', '));
  }
  const middleware = once(flows.map((flow) => flow.relay_application_ids.map((id) => names.get(id) ?? '').filter(Boolean).join(' → ')));
  return (
    <Stack spacing={1}>
      {/* The panel names the interface itself, whatever the label choice on the map:
          its code is unique, while two interfaces can share a name. */}
      <Typography variant="h6">{title}</Typography>
      {[...targets].map(([served, sources]) => line(`${sources} → ${served}`))}
      {intf.name !== title && line(intf.name)}
      <Stack spacing={0.5}>
        {line(t('pages.interfaceMap.criticalityValue', { value: criticality }))}
        {line(t('pages.interfaceMap.route', { value: once(flows.map((flow) => routeTypeLabel(t, flow.route))).join(', ') || '-' }))}
        {middleware.length > 0 && line(t('pages.interfaceMap.middlewareValue', { value: middleware.join(', ') }))}
        <InterfaceContents intf={intf} group={group} onOpenJob={onOpenJob} />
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
