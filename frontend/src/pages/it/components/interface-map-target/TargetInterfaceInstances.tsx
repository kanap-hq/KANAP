import { Box, Button, Stack, Typography } from '@mui/material';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { StatusText } from '../interface-instances/InstanceSummary';
import { FlowLines } from './MapFlows';
import { instanceGapKeys, instanceHref, type TargetMapFlow, type TargetMapInterface } from './targetMap';

const lineSx = { fontSize: 12, lineHeight: 1.35 } as const;
const markSx = { ...lineSx, display: 'flex', alignItems: 'center', gap: 0.5, color: 'kanap.text.secondary' } as const;

/**
 * The instances of a link of the business view that the instance selection keeps: each named (its name, else its
 * environment), with its environment, lifecycle, the environments it uses and its gaps in words. A click opens it
 * in the Environments tab of its interface. What travels is said once when every instance carries the same, else on each.
 */
export default function TargetInterfaceInstances({ intf, flows = [], group }: {
  intf: TargetMapInterface;
  flows?: ReadonlyArray<TargetMapFlow & { interface_instance_id: string }>;
  /** The companies that make the whole group. */
  group?: string[];
}) {
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const base = 'pages.interfaceMap.instances';
  const same = new Set(flows.map((flow) => JSON.stringify([flow.messages, flow.companies]))).size === 1;
  return (
    <Stack spacing={0.75} sx={{ mt: 1 }}>
      {same && <Box><FlowLines intf={intf} flow={flows[0]} group={group} /></Box>}
      <Typography variant="subtitle2">{t('workspace.interface.instances.count', { count: intf.instances.length })}</Typography>
      {intf.instances.map((instance) => (
        <Box key={instance.interface_instance_id} sx={{ borderRadius: 1, border: (theme) => `1px solid ${theme.palette.divider}`, p: 0.75 }}>
          <Button
            variant="text"
            size="small"
            onClick={() => navigate(instanceHref(intf, instance.interface_instance_id))}
            sx={{ justifyContent: 'flex-start', textAlign: 'left', px: 0, minWidth: 0 }}
          >
            {instance.name?.trim() || environmentLabel(t, instance.environment)}
          </Button>
          {/* Without a name, the title already says the attachment. */}
          {instance.name?.trim() && (
            <Typography sx={lineSx}>{t(`${base}.attachment`, { env: environmentLabel(t, instance.environment) })}</Typography>
          )}
          {instance.computed_lifecycle === null
            ? <Typography sx={lineSx}>{t('workspace.interface.exchange.unknown')}</Typography>
            : <StatusText code={instance.computed_lifecycle ?? instance.lifecycle} />}
          {instance.used_environments.length > 0 && (
            <Typography sx={lineSx}>
              {t(`${base}.used`, { envs: instance.used_environments.map((env) => environmentLabel(t, env)).join(', ') })}
            </Typography>
          )}
          {!same && flows.filter((flow) => flow.interface_instance_id === instance.interface_instance_id)
            .map((flow) => <FlowLines key={flow.interface_instance_id} dense intf={intf} flow={flow} group={group} />)}
          {[...instanceGapKeys(instance).map((key) => t(`components.interfacePath.gaps.${key}`)),
            ...(instance.continuity === 'discontinuous' ? [t('workspace.interface.instances.discontinuous')] : [])].map((text) => (
            <Typography key={text} sx={markSx}>
              <WarningAmberRoundedIcon aria-hidden sx={{ fontSize: 14, color: 'kanap.orange' }} />
              {text}
            </Typography>
          ))}
        </Box>
      ))}
    </Stack>
  );
}
