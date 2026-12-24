import type { ReactNode } from 'react';
import { StatusText } from '../interface-instances/InstanceSummary';
import { Box, Button, Stack, Typography } from '@mui/material';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { getRoleLabel } from '../../../../utils/interfaceBindingLabels';
import { gapKeys } from '../interface-instances/labels';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import TargetLinkConnections from './TargetLinkConnections';
import { FlowLines } from './MapFlows';
import { deploymentNames, edgeInstances, instanceHref, type TargetMapDeployment, type TargetMapEdge, type TargetMapInterface, type TargetMapUsage } from './targetMap';

const SHOWN_USAGES = 10;
const lineSx = { fontSize: 12, lineHeight: 1.35 } as const;
const markSx = { ...lineSx, display: 'flex', alignItems: 'center', gap: 0.5, color: 'kanap.text.secondary' } as const;
const boxSx = { borderRadius: 1, border: (theme: any) => `1px solid ${theme.palette.divider}`, p: 0.75 } as const;
const tech = 'pages.interfaceMap.technical';

/** The job name and endpoints of a usage, one line per value set, nothing for an empty one. */
function ValueLines({ usage }: { usage: TargetMapUsage }) {
  const { t } = useTranslation(['it']);
  return (
    <>
      {([['pages.interfaceMap.job', usage.env_job_name], ['pages.maps.sourceEndpoint', usage.source_endpoint],
        ['pages.maps.targetEndpoint', usage.target_endpoint]] as const).filter(([, value]) => value?.trim()).map(([key, value]) => (
        <Typography key={key} sx={{ ...lineSx, overflowWrap: 'anywhere' }}>{t(key, { value })}</Typography>
      ))}
    </>
  );
}

/**
 * A usage: its interface, its instance (title, attachment), its leg, its own values unless its link says them once,
 * and its gaps in words; a click opens the instance.
 */
function UsageCard({ usage, intf, group, values = true }: { usage: TargetMapUsage; intf?: TargetMapInterface; group?: string[]; values?: boolean }) {
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const name = usage.interface_instance_name?.trim();
  return (
    <Box sx={boxSx}>
      <Button variant="text" size="small" disabled={!intf}
        onClick={() => intf && navigate(instanceHref(intf, usage.interface_instance_id))}
        sx={{ justifyContent: 'flex-start', textAlign: 'left', px: 0, minWidth: 0, height: 'auto' }}>
        {/* An interface the read does not name still has a button that says so. */}
        {intf ? [intf.interface_reference, intf.name].filter(Boolean).join(' · ') : t('pages.interfaceMap.unavailable')}
      </Button>
      <Typography sx={lineSx}>{name || environmentLabel(t, usage.environment)}</Typography>
      {name && <Typography sx={lineSx}>{t('pages.interfaceMap.instances.attachment', { env: environmentLabel(t, usage.environment) })}</Typography>}
      {usage.leg_type && <Typography sx={lineSx}>{legTypeLabel(t, usage.leg_type)}</Typography>}
      {usage.status && <StatusText code={usage.status} />}
      {values && <ValueLines usage={usage} />}
      <FlowLines dense intf={intf} flow={{ messages: usage.messages ?? [], companies: usage.companies ?? null }} group={group} />
      {gapKeys(usage, usage.environment).map((key) => (
        <Typography key={key} sx={markSx}>
          <WarningAmberRoundedIcon aria-hidden sx={{ fontSize: 14, color: 'kanap.orange' }} />
          {t(`components.interfacePath.gaps.${key}`)}
        </Typography>
      ))}
    </Box>
  );
}

/**
 * The panel of a link of the map by instance: a shared configuration's values once (the same for all its usages),
 * its visible usages (ten shown, the rest counted, each with its own values when private), then the network
 * connections of its configuration, read once.
 */
export function TargetEdgePanel({ edge, interfaces, group, params, heading }: {
  edge: TargetMapEdge;
  interfaces: ReadonlyMap<string, TargetMapInterface>;
  /** The companies that make the whole group. */
  group?: string[];
  params: Record<string, string>;
  heading: string;
}) {
  const { t } = useTranslation(['it', 'common']);
  const first = edge.usages[0];
  const ids = new Set(edge.usages.map((usage) => usage.id));
  const shared = edge.provenance === 'shared';
  return (
    <Stack spacing={0.75}>
      {edge.shared_leg_name && <Typography sx={lineSx}>{t('workspace.interface.instances.halfInterface', { name: edge.shared_leg_name })}</Typography>}
      {shared && first && <ValueLines usage={first} />}
      {edge.usages.length > 1 && <Typography variant="subtitle2">{t(`${tech}.instances`, { count: edgeInstances(edge) })}</Typography>}
      {edge.usages.slice(0, SHOWN_USAGES).map((usage) => (
        <UsageCard key={usage.id} usage={usage} intf={interfaces.get(usage.interface_id)} group={group} values={!shared} />
      ))}
      {edge.usages.length > SHOWN_USAGES && (
        <Typography sx={{ ...lineSx, color: 'kanap.text.secondary' }}>{t(`${tech}.moreUsages`, { count: edge.usages.length - SHOWN_USAGES })}</Typography>
      )}
      {first && (
        <TargetLinkConnections key={edge.id} interfaceId={first.interface_id} params={params} heading={heading}
          // The links of a shared configuration are the same for all its usages; a private link is its usage's.
          keep={(link) => (edge.shared_config_id
            ? link.shared_config_id === edge.shared_config_id
            : link.owner === 'binding' && link.usages.some((usage) => ids.has(usage.interface_binding_id)))} />
      )}
    </Stack>
  );
}

/** What the panel of a deployment adds to its application's: the deployment, its roles, what travels (`children`) and its internal transformations. */
export function TargetDeploymentDetails({ deployment, interfaces, group, children }: {
  deployment: TargetMapDeployment;
  interfaces: ReadonlyMap<string, TargetMapInterface>;
  /** The companies that make the whole group. */
  group?: string[];
  children?: ReactNode;
}) {
  const { t } = useTranslation(['it', 'common']);
  const { detail } = deploymentNames(t, deployment);
  return (
    <Stack spacing={0.5}>
      {detail && <Typography variant="body2">{detail}</Typography>}
      {deployment.roles.length > 0 && (
        <Typography variant="body2">{t(`${tech}.roles`, { value: deployment.roles.map((role) => getRoleLabel(t, role)).join(', ') })}</Typography>
      )}
      {children}
      {deployment.internal_usages.length > 0 && (
        <Stack spacing={0.75}>
          <Typography variant="subtitle2">{t(`${tech}.internal`)}</Typography>
          {deployment.internal_usages.map((usage) => <UsageCard key={usage.id} usage={usage} intf={interfaces.get(usage.interface_id)} group={group} />)}
        </Stack>
      )}
    </Stack>
  );
}
