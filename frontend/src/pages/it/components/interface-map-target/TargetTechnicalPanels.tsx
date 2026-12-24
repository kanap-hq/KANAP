import { Fragment, type ReactNode } from 'react';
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
import { JobLink } from './MapJobs';
import { deploymentNames, instanceHref, type TargetMapDeployment, type TargetMapEdge, type TargetMapInterface, type TargetMapUsage } from './targetMap';

const lineSx = { fontSize: 12, lineHeight: 1.35 } as const;
const markSx = { ...lineSx, display: 'flex', alignItems: 'center', gap: 0.5, color: 'kanap.text.secondary' } as const;
const boxSx = { borderRadius: 1, border: (theme: any) => `1px solid ${theme.palette.divider}`, p: 0.75 } as const;
const tech = 'pages.interfaceMap.technical';

/** The jobs of a usage in their order, each opening its window, with its addresses: one line per value set, nothing for an empty one. */
function JobLines({ usage, onOpen }: { usage: TargetMapUsage; onOpen: (job: string) => void }) {
  const { t } = useTranslation(['it']);
  const line = { ...lineSx, overflowWrap: 'anywhere' } as const;
  return (
    <>
      {(usage.jobs ?? []).map((job) => (
        <Fragment key={job.id}>
          <Typography component="div" sx={line}>{t('pages.interfaceMap.jobLabel')} <JobLink name={job.name} onOpen={() => onOpen(job.id)} /></Typography>
          {([['pages.maps.sourceEndpoint', job.source_addresses], ['pages.maps.targetEndpoint', job.target_addresses]] as const)
            .filter(([, value]) => value?.trim())
            .map(([key, value]) => <Typography key={key} sx={line}>{t(key, { value: value!.split('\n').join(', ') })}</Typography>)}
        </Fragment>
      ))}
    </>
  );
}

/** Opens the window of a job, seen from the interface of the usage. */
type OpenJob = (interfaceId: string, job: string) => void;

/**
 * A usage: its interface, its instance (title, attachment), its leg, its values
 * and its gaps in words; a click opens the instance.
 */
function UsageCard({ usage, intf, group, onOpenJob }: { usage: TargetMapUsage; intf?: TargetMapInterface; group?: string[]; onOpenJob: OpenJob }) {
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
      <JobLines usage={usage} onOpen={(job) => onOpenJob(usage.interface_id, job)} />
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

/** The panel of a link of the map by instance: its usage, then the usage's network connections. */
export function TargetEdgePanel({ edge, interfaces, group, params, heading, onOpenJob }: {
  edge: TargetMapEdge;
  interfaces: ReadonlyMap<string, TargetMapInterface>;
  /** The companies that make the whole group. */
  group?: string[];
  params: Record<string, string>;
  heading: string;
  onOpenJob: OpenJob;
}) {
  const { usage } = edge;
  return (
    <Stack spacing={0.75}>
      <UsageCard usage={usage} intf={interfaces.get(usage.interface_id)} group={group} onOpenJob={onOpenJob} />
      <TargetLinkConnections key={edge.id} interfaceId={usage.interface_id} params={params} heading={heading}
        keep={(link) => link.usage.interface_binding_id === usage.id} />
    </Stack>
  );
}

/** What the panel of a deployment adds to its application's: the deployment, its roles, what travels (`children`) and its internal transformations. */
export function TargetDeploymentDetails({ deployment, interfaces, group, onOpenJob, children }: {
  deployment: TargetMapDeployment;
  interfaces: ReadonlyMap<string, TargetMapInterface>;
  /** The companies that make the whole group. */
  group?: string[];
  onOpenJob: OpenJob;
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
          {deployment.internal_usages.map((usage) => <UsageCard key={usage.id} usage={usage} intf={interfaces.get(usage.interface_id)} group={group} onOpenJob={onOpenJob} />)}
        </Stack>
      )}
    </Stack>
  );
}
