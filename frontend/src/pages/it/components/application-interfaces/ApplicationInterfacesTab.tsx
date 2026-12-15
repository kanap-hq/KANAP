import React from 'react';
import { Alert, Box, Button, CircularProgress, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { MONO_FONT_FAMILY } from '../../../../config/ThemeContext';
import { compareEnvironments, environmentLabel } from '../../../../utils/applicationEnvironments';
import { deploymentLabelFull, type DeploymentLabelPieces } from '../../../../utils/deploymentLabel';
import DeploymentLabel from '../DeploymentLabel';

type EndRole = 'source' | 'middleware' | 'target';

/**
 * A row of `GET /interfaces/by-application/:id`. With `view=usages`, one per interface, interface instance and
 * deployment of the application (`environment` is the instance's attachment, `deployment` the application's real
 * deployment); an interface without usage keeps one row without instance. Without it, one per binding environment.
 */
export type ApplicationInterfaceEntry = {
  id: string;
  interface_reference?: string | null;
  interface_id?: string | null;
  name: string;
  environment: string | null;
  source_application_id?: string | null;
  source_application_name?: string | null;
  source_application_reference?: string | null;
  target_application_id?: string | null;
  target_application_name?: string | null;
  target_application_reference?: string | null;
  middleware_application_ids?: string[];
  middleware_application_names?: string[];
  via_middleware: boolean;
  deployment?: (DeploymentLabelPieces & { id: string }) | null;
  interface_instance_id?: string | null;
  interface_instance_name?: string | null;
  roles?: EndRole[];
};

/** The middleware of an interface row, without the open application itself (it does not route through itself). */
export function viaMiddlewareLabel(row: ApplicationInterfaceEntry, appId: string, t: TFunction) {
  if (!row.via_middleware) return '—';
  const ids = row.middleware_application_ids || [];
  const all = (row.middleware_application_names || []).filter(Boolean);
  const others = (row.middleware_application_names || [])
    .map((name, index) => ({ name, id: ids[index] }))
    .filter((item) => item.name && item.id !== appId)
    .map((item) => item.name);
  if (others.length > 0) return t('workspace.application.interfaces.viaNames', { names: others.join(', ') });
  return all.length > 0 ? '—' : t('components.createVersion.viaMiddleware');
}

const linkSx = {
  display: 'inline-flex', alignItems: 'center', gap: 1, minWidth: 0, color: 'inherit', textDecoration: 'none',
  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2, borderRadius: '2px' },
} as const;

const NO_INSTANCE = 'no-instance';
const NO_DEPLOYMENT = 'no-deployment';
type Group = { key: string; deployment: ApplicationInterfaceEntry['deployment']; rows: ApplicationInterfaceEntry[] };

/** One group per real deployment of the application, then the rows of an unknown deployment, then those without instance. */
function groupByDeployment(rows: ApplicationInterfaceEntry[], t: TFunction): Group[] {
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const key = !row.interface_instance_id ? NO_INSTANCE : row.deployment?.id ?? NO_DEPLOYMENT;
    const group = groups.get(key) ?? { key, deployment: row.interface_instance_id ? row.deployment ?? null : null, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  const rank = (group: Group) => (group.key === NO_INSTANCE ? 2 : group.deployment ? 0 : 1);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b)
    || (a.deployment && b.deployment ? compareEnvironments(a.deployment.environment, b.deployment.environment)
      || deploymentLabelFull(t, a.deployment).localeCompare(deploymentLabelFull(t, b.deployment), undefined, { sensitivity: 'base' }) : 0));
}

function rolesOf(row: ApplicationInterfaceEntry, appId: string): EndRole[] {
  if (row.roles?.length) return row.roles;
  if (row.source_application_id === appId) return ['source'];
  if (row.target_application_id === appId) return ['target'];
  return ['middleware'];
}

function InstanceCell({ row }: { row: ApplicationInterfaceEntry }) {
  const { t } = useTranslation(['it']);
  if (!row.interface_instance_id) return <>—</>;
  const attachment = environmentLabel((key) => t(key), row.environment);
  const used = row.deployment?.environment;
  const outside = !!used && !!row.environment && used !== row.environment;
  const name = row.interface_instance_name?.trim();
  const hint = outside
    ? t('workspace.application.interfaces.instances.outside', { environment: attachment, used: environmentLabel((key) => t(key), used) })
    : '';
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
      <span>{name || attachment}</span>
      {outside && name && (
        <Typography component="span" sx={(theme) => ({ fontSize: 12, color: theme.palette.kanap.text.tertiary })}>{attachment}</Typography>
      )}
      {outside && (
        <TextTooltip title={hint} asChild>
          <SwapHorizIcon role="img" aria-hidden={false} aria-label={hint} sx={(theme) => ({ fontSize: 16, color: theme.palette.kanap.text.secondary })} />
        </TextTooltip>
      )}
    </Box>
  );
}

function Rows({ appId, rows, interfaceHref, applicationHref }: {
  appId: string; rows: ApplicationInterfaceEntry[]; interfaceHref: (id: string) => string; applicationHref: (id: string) => string;
}) {
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const header = (key: string) => t(`workspace.application.interfaces.${key}`);
  return (
    <Table
      size="small"
      sx={(theme) => ({
        '& th': { fontSize: 11, fontWeight: 500, color: theme.palette.kanap.text.tertiary, borderBottom: `1px solid ${theme.palette.kanap.border.default}`, py: '5px' },
        '& td': { fontSize: 13, color: theme.palette.kanap.text.primary, borderBottom: `1px solid ${theme.palette.kanap.border.soft}`, py: '6px' },
        '& tbody tr': { cursor: 'pointer' },
        '& tbody tr:hover': { bgcolor: theme.palette.kanap.bg.hover },
      })}
    >
      <TableHead>
        <TableRow>
          <TableCell>{header('interfaceName')}</TableCell>
          <TableCell sx={{ width: 200 }}>{header('instances.instance')}</TableCell>
          <TableCell sx={{ width: 130 }}>{header('instances.role')}</TableCell>
          <TableCell sx={{ width: 220 }}>{header('instances.counterpart')}</TableCell>
          <TableCell sx={{ width: 170 }}>{header('viaMiddleware')}</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((row) => {
          const href = interfaceHref(row.interface_reference || row.id);
          const inbound = row.target_application_id === appId && row.source_application_id !== appId;
          const outbound = row.source_application_id === appId && row.target_application_id !== appId;
          const counterpartId = inbound ? row.source_application_id : outbound ? row.target_application_id : null;
          const counterpartRef = inbound ? row.source_application_reference : outbound ? row.target_application_reference : null;
          const counterpartName = inbound ? row.source_application_name : outbound ? row.target_application_name
            : `${row.source_application_name || '—'} → ${row.target_application_name || '—'}`;
          return (
            <TableRow
              key={`${row.id}:${row.interface_instance_id ?? ''}:${row.deployment?.id ?? ''}`}
              onClick={(event) => { if (!(event.target as HTMLElement).closest('a')) navigate(href); }}
            >
              <TableCell>
                <Box component={RouterLink} to={href} sx={linkSx}>
                  {row.interface_reference && (
                    <Typography component="span" sx={(theme) => ({ fontFamily: MONO_FONT_FAMILY, fontSize: 12, color: theme.palette.kanap.text.secondary })}>
                      {row.interface_reference}
                    </Typography>
                  )}
                  <Typography component="span" sx={{ fontSize: 13 }} noWrap>{row.name}</Typography>
                </Box>
              </TableCell>
              <TableCell><InstanceCell row={row} /></TableCell>
              <TableCell>{rolesOf(row, appId).map((role) => header(`instances.roles.${role}`)).join(', ')}</TableCell>
              <TableCell>
                {counterpartId && counterpartName ? (
                  <Box component={RouterLink} to={applicationHref(counterpartRef || counterpartId)} sx={{ ...linkSx, '&:hover': { textDecoration: 'underline' } }}>
                    {counterpartName}
                  </Box>
                ) : (counterpartName || '—')}
              </TableCell>
              <TableCell>{viaMiddlewareLabel(row, appId, t)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/**
 * The Interfaces tab of an application on the interface model: one row per interface instance and deployment of
 * the application, grouped by that real deployment (an instance of another environment that uses it says so), then
 * the interfaces without instance. The tab's count stays the page's: distinct interfaces.
 */
export default function ApplicationInterfacesTab({ appId, rows, loading, error, onRetry, interfaceHref, applicationHref }: {
  appId: string;
  rows: ApplicationInterfaceEntry[];
  loading: boolean;
  /** The read's error, if it failed: a refusal is said as such, anything else offers to try again. */
  error: unknown;
  onRetry: () => void;
  interfaceHref: (id: string) => string;
  applicationHref: (id: string) => string;
}) {
  const { t } = useTranslation(['it', 'common']);
  const groups = React.useMemo(() => groupByDeployment(rows, t), [rows, t]);
  const titleId = React.useId();
  const muted: SxProps<Theme> = (theme) => ({ fontSize: 13, color: theme.palette.kanap.text.tertiary });

  if (loading) {
    return <Box sx={{ display: 'flex', py: 2 }}><CircularProgress size={20} aria-label={t('common:selects.loadingEllipsis')} /></Box>;
  }
  if (error && rows.length === 0) {
    if ((error as { response?: { status?: number } }).response?.status === 403) {
      return <Typography sx={muted}>{t('workspace.application.interfaces.instances.withheld')}</Typography>;
    }
    return (
      <Alert severity="error" action={<Button color="inherit" size="small" onClick={onRetry}>{t('common:buttons.retry')}</Button>}>
        {t('workspace.application.interfaces.loadFailed')}
      </Alert>
    );
  }
  if (rows.length === 0) return <Typography sx={muted}>{t('workspace.application.interfaces.noInterfaces')}</Typography>;

  return (
    <Stack spacing={3}>
      {groups.map((group, index) => (
        <Box key={group.key} component="section" aria-labelledby={`${titleId}-${index}`}>
          <Box id={`${titleId}-${index}`} sx={{ fontFamily: MONO_FONT_FAMILY, fontSize: 14, fontWeight: 500, mb: 1.25 }}>
            {group.deployment
              ? <DeploymentLabel deployment={group.deployment} />
              : t(`workspace.application.interfaces.instances.${group.key === NO_INSTANCE ? 'withoutInstance' : 'unknownDeployment'}`)}
          </Box>
          <Rows appId={appId} rows={group.rows} interfaceHref={interfaceHref} applicationHref={applicationHref} />
        </Box>
      ))}
    </Stack>
  );
}
