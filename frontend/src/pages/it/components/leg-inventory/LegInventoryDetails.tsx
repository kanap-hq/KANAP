import { StatusText } from '../interface-instances/InstanceSummary';
import type React from 'react';
import { Box, IconButton, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import type { Theme } from '@mui/material/styles';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { MONO_FONT_FAMILY } from '../../../../config/ThemeContext';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import DeploymentLabel from '../DeploymentLabel';
import { configurationPath } from './ConfigurationDeletion';
import type { InventoryCell, InventoryConfiguration, InventoryDeployment, InventoryInterface, LegLine } from './types';

const base = 'workspace.application.legs';

const tableSx = (theme: Theme) => ({
  '& th': { fontSize: 11, fontWeight: 500, color: theme.palette.kanap.text.tertiary, borderBottom: `1px solid ${theme.palette.kanap.border.default}`, py: '4px' },
  '& td': { fontSize: 13, color: theme.palette.kanap.text.primary, borderBottom: `1px solid ${theme.palette.kanap.border.soft}`, py: '5px' },
});

const linkSx = {
  display: 'inline-flex', alignItems: 'center', gap: 1, minWidth: 0, color: 'inherit', textDecoration: 'none',
  '&:hover': { textDecoration: 'underline' },
  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2, borderRadius: '2px' },
} as const;

/** An interface by its reference and name, opening its page on the Environments tab. */
export function InterfaceLink({ item, href }: { item: InventoryInterface; href: (id: string) => string }) {
  return (
    <Box component={RouterLink} to={href(item.interface_reference || item.id)} sx={linkSx} onClick={(event: React.MouseEvent) => event.stopPropagation()}>
      {item.interface_reference && (
        <Typography component="span" sx={(theme) => ({ fontFamily: MONO_FONT_FAMILY, fontSize: 12, color: theme.palette.kanap.text.secondary })}>
          {item.interface_reference}
        </Typography>
      )}
      <Typography component="span" sx={{ fontSize: 13 }} noWrap>{item.name}</Typography>
    </Box>
  );
}

/** A deployment: its application's name and its label; a deployment gone since is said unknown. */
function Deployment({ deployment }: { deployment: InventoryDeployment | null }) {
  const { t } = useTranslation(['it']);
  if (!deployment) return <>{t('workspace.application.interfaces.instances.unknownDeployment')}</>;
  return <>{deployment.application_name} · <DeploymentLabel deployment={deployment} /></>;
}

function Pair({ source, target }: { source: InventoryDeployment | null; target: InventoryDeployment | null }) {
  return <><Deployment deployment={source} /> → <Deployment deployment={target} /></>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Box>
      <Typography component="h4" sx={{ m: 0, mb: 0.5, fontSize: 12, fontWeight: 500 }}>{title}</Typography>
      {children}
    </Box>
  );
}

/** The instance of a private binding (its name, else its attachment), marked when a deployment is of another environment. */
function InstanceCell({ cell }: { cell: InventoryCell }) {
  const { t } = useTranslation(['it']);
  const label = (value: string) => environmentLabel((key) => t(key), value);
  const attachment = label(cell.environment);
  const used = [...new Set([cell.source_deployment?.environment, cell.target_deployment?.environment]
    .filter((environment): environment is string => !!environment && environment !== cell.environment))];
  const hint = used.length ? t(`${base}.outside`, { environment: attachment, used: used.map(label).join(', ') }) : '';
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
      <span>{cell.interface_instance_name?.trim() || attachment}</span>
      {hint && (
        <TextTooltip title={hint} asChild>
          <SwapHorizIcon role="img" aria-hidden={false} aria-label={hint} sx={(theme) => ({ fontSize: 16, color: theme.palette.kanap.text.secondary })} />
        </TextTooltip>
      )}
    </Box>
  );
}

/**
 * The unfolded line of the inventory, from the data of the page already read: the shared configurations with their
 * two deployments and their usages ("unused" without), the private bindings with their instance, and the interfaces
 * attached to the half-interface without any binding yet. `onDelete`, for an administrator: an unused configuration's deletion.
 */
export default function LegInventoryDetails({ line, interfaceHref, onDelete }: {
  line: LegLine;
  interfaceHref: (id: string) => string;
  onDelete?: (configuration: InventoryConfiguration) => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const empty = !line.configurations.length && !line.private_cells.length && !line.unbound_interfaces.length;
  return (
    <Stack spacing={1.5} sx={{ py: 1, pl: 5 }}>
      {line.configurations.length > 0 && (
        <Section title={t(`${base}.configurations`)}>
          <Table size="small" sx={tableSx}>
            <TableHead>
              <TableRow>
                <TableCell>{t('workspace.interface.instances.deployments')}</TableCell>
                <TableCell sx={{ width: 160 }}>{t(`${base}.use`)}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {line.configurations.map((configuration) => (
                <TableRow key={configuration.id}>
                  <TableCell><Pair source={configuration.source_deployment} target={configuration.target_deployment} /></TableCell>
                  <TableCell>
                    {configuration.usage_count ? (
                      <Box component="details">
                        <Box component="summary" sx={{ cursor: 'pointer' }}>
                          {t(`${base}.usages`, { count: configuration.usage_count })}
                        </Box>
                        {configuration.usages.map(usage => (
                          <Box key={usage.interface_binding_id} sx={{ mt: 1 }}>
                            <InterfaceLink item={usage.interface} href={id =>
                              `${interfaceHref(id)}?instance=${encodeURIComponent(usage.interface_instance_id)}`} />
                            <Typography variant="caption" component="div">
                              {usage.interface_instance_name || environmentLabel(t, usage.environment)}
                            </Typography>
                            {usage.status && <StatusText code={usage.status} />}
                          </Box>
                        ))}
                      </Box>
                    ) : (
                      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                        <span>{t(`${base}.unused`)}</span>
                        {onDelete && (
                          <TextTooltip title={t('common:buttons.delete')} asChild>
                            <IconButton size="small" sx={{ p: 0.25, my: -0.25 }} onClick={() => onDelete(configuration)}
                              aria-label={t(`${base}.deleteConfiguration.deleteNamed`, { path: configurationPath(t, configuration) })}>
                              <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                            </IconButton>
                          </TextTooltip>
                        )}
                      </Stack>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      )}
      {line.private_cells.length > 0 && (
        <Section title={t(`${base}.bindings`)}>
          <Table size="small" sx={tableSx}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ width: '35%' }}>{t(`${base}.interface`)}</TableCell>
                <TableCell sx={{ width: 180 }}>{t('workspace.interface.instances.instance')}</TableCell>
                <TableCell>{t('workspace.interface.instances.deployments')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {line.private_cells.map((cell) => (
                <TableRow key={cell.interface_binding_id}>
                  <TableCell><InterfaceLink item={cell.interface} href={id =>
                    `${interfaceHref(id)}?instance=${encodeURIComponent(cell.interface_instance_id)}`} /></TableCell>
                  <TableCell><InstanceCell cell={cell} />{cell.status && <StatusText code={cell.status} />}</TableCell>
                  <TableCell><Pair source={cell.source_deployment} target={cell.target_deployment} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      )}
      {line.unbound_interfaces.length > 0 && (
        <Section title={t(`${base}.attachedWithoutBinding`)}>
          <Stack spacing={0.5}>
            {line.unbound_interfaces.map((item) => <Box key={item.id}><InterfaceLink item={item} href={interfaceHref} /></Box>)}
          </Stack>
        </Section>
      )}
      {empty && (
        <Typography sx={(theme) => ({ fontSize: 13, color: theme.palette.kanap.text.tertiary })}>
          {t(line.kind === 'private_leg' ? `${base}.noBinding` : `${base}.nothing`)}
        </Typography>
      )}
    </Stack>
  );
}
