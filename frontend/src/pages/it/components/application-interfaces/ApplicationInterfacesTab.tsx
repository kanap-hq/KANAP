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
import { accessRefused } from '../../../../auth/useInterfaceQuery';
import { routeTypeLabel } from '../../../../utils/interfaceLegType';
import { StatusText } from '../interface-instances/InstanceSummary';

type EndRole = 'source' | 'middleware' | 'target';

/**
 * A row of `GET /interfaces/by-application/:id`. With `view=usages`, one per interface, interface instance and
 * deployment of the application (`environment` is the instance's attachment, `deployment` the application's real
 * deployment); an interface without usage keeps one row without instance.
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
  counterparts?: Array<{ id: string; name: string; sequential_id: string | null; routes: string[]; roles?: EndRole[]; middleware_names?: string[] }>;
  usages?: Array<{ id: string; label: string | null; status: string | null }>;
};

/** A row of the tab: keep the instance identity, including for unnamed instances. */
type TabRow = ApplicationInterfaceEntry & { instance_count: number };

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

const NO_BINDING = 'no-binding';
const NO_DEPLOYMENT = 'no-deployment';
const ROLE_ORDER: EndRole[] = ['source', 'middleware', 'target'];
type Group = { key: string; deployment: ApplicationInterfaceEntry['deployment']; rows: Map<string, TabRow> };

/**
 * One group per real deployment of the application, then the rows of an unknown deployment, then the interfaces
 * none of whose usages reaches a deployment of the application. Only older responses without usages still need grouping by title.
 */
function groupByDeployment(rows: ApplicationInterfaceEntry[], t: TFunction): Array<Omit<Group, 'rows'> & { rows: TabRow[] }> {
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const key = !row.interface_instance_id ? NO_BINDING : row.deployment?.id ?? NO_DEPLOYMENT;
    const group = groups.get(key) ?? { key, deployment: row.interface_instance_id ? row.deployment ?? null : null, rows: new Map() };
    const rowKey = row.usages && row.interface_instance_id || `${row.id}:${row.environment ?? ''}:${row.interface_instance_name?.trim() ?? ''}`;
    const same = group.rows.get(rowKey);
    if (same && row.interface_instance_id) {
      same.instance_count += 1;
      same.roles = ROLE_ORDER.filter((role) => same.roles?.includes(role) || row.roles?.includes(role));
    } else if (!same) group.rows.set(rowKey, { ...row, instance_count: row.interface_instance_id ? 1 : 0 });
    groups.set(key, group);
  }
  const rank = (group: Group) => (group.key === NO_BINDING ? 2 : group.deployment ? 0 : 1);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b)
    || (a.deployment && b.deployment ? compareEnvironments(a.deployment.environment, b.deployment.environment)
      || deploymentLabelFull(t, a.deployment).localeCompare(deploymentLabelFull(t, b.deployment), undefined, { sensitivity: 'base' }) : 0))
    .map((group) => ({ ...group, rows: [...group.rows.values()] }));
}

/** The roles its usages state, else those of the interface: its business ends, or its declared middleware. */
function rolesOf(row: ApplicationInterfaceEntry, appId: string): EndRole[] {
  if (row.roles?.length) return row.roles;
  const declared = ROLE_ORDER.filter((role) => (role === 'source' ? row.source_application_id === appId
    : role === 'target' ? row.target_application_id === appId : (row.middleware_application_ids ?? []).includes(appId)));
  return declared.length ? declared : ['middleware'];
}

function InstanceCell({ row }: { row: TabRow }) {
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
      <span>
        {row.instance_count > 1
          ? t('workspace.application.interfaces.instances.together', { label: name || attachment, count: row.instance_count })
          : name || attachment}
      </span>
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
  appId: string; rows: TabRow[]; interfaceHref: (id: string) => string; applicationHref: (id: string) => string;
}) {
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  const showRoutes = (row: TabRow) => new Set(row.counterparts?.flatMap(peer => peer.routes.map(route =>
    JSON.stringify([route, peer.middleware_names])))).size > 1;
  const routesByPeer = rows.every(row => row.counterparts?.length) &&
    rows.some(showRoutes);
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
          {/* On a narrow page the other columns give up their free room before the name is cut into pieces. */}
          <TableCell sx={{ minWidth: 280 }}>{header('interfaceName')}</TableCell>
          <TableCell sx={{ width: 200 }}>{header('instances.instance')}</TableCell>
          <TableCell sx={{ width: 130 }}>{header('instances.role')}</TableCell>
          <TableCell sx={{ width: routesByPeer ? '36%' : 220 }}>{header('instances.counterpart')}</TableCell>
          {!routesByPeer && <TableCell sx={{ width: 170 }}>{header('viaMiddleware')}</TableCell>}
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((row) => {
          const path = interfaceHref(row.interface_reference || row.id);
          const href = row.usages && row.interface_instance_id ? `${path}?instance=${encodeURIComponent(row.interface_instance_id)}` : path;
          const mixed = routesByPeer || showRoutes(row);
          const inbound = row.target_application_id === appId && row.source_application_id !== appId;
          const outbound = row.source_application_id === appId && row.target_application_id !== appId;
          const counterpartId = inbound ? row.source_application_id : outbound ? row.target_application_id : null;
          const counterpartRef = inbound ? row.source_application_reference : outbound ? row.target_application_reference : null;
          const counterpartName = inbound ? row.source_application_name : outbound ? row.target_application_name
            : `${row.source_application_name || '—'} → ${row.target_application_name || '—'}`;
          return (
            <TableRow
              key={row.interface_instance_id ?? row.id}
              onClick={(event) => { if (!(event.target as HTMLElement).closest('a')) navigate(href); }}
            >
              <TableCell>
                <Box component={RouterLink} to={href} sx={linkSx}>
                  {row.interface_reference && (
                    <Typography component="span" sx={(theme) => ({ fontFamily: MONO_FONT_FAMILY, whiteSpace: 'nowrap', fontSize: 12, color: theme.palette.kanap.text.secondary })}>
                      {row.interface_reference}
                    </Typography>
                  )}
                  <Typography component="span" sx={{ fontSize: 13, overflowWrap: 'anywhere' }}>{row.name}</Typography>
                </Box>
              </TableCell>
              <TableCell>
                <InstanceCell row={row} />
                {row.usages?.map(usage => (
                  <Stack key={usage.id} direction="row" alignItems="center" spacing={1} useFlexGap flexWrap="wrap">
                    {usage.label && <Typography variant="caption">{usage.label}</Typography>}
                    {usage.status && <StatusText code={usage.status} />}
                  </Stack>
                ))}
              </TableCell>
              <TableCell>{rolesOf(row, appId).map((role) => header(`instances.roles.${role}`)).join(', ')}</TableCell>
              <TableCell>
                {row.counterparts ? row.counterparts.length ? row.counterparts.map((peer, index) => (
                  <React.Fragment key={peer.id}>
                    {index > 0 && (mixed ? <br /> : ', ')}
                    <Box component={RouterLink} to={applicationHref(peer.sequential_id || peer.id)} sx={{ ...linkSx, '&:hover': { textDecoration: 'underline' } }}>
                      {peer.name}
                    </Box>
                    {mixed && <Typography component="span" variant="caption" color="text.secondary">
                      {' · '}{peer.routes.map(route => route === 'direct' ? routeTypeLabel(t, route) : peer.middleware_names?.length
                        ? t('workspace.application.interfaces.viaNames', { names: peer.middleware_names.join(', ') }) : routeTypeLabel(t, route)).join(', ')}
                    </Typography>}
                  </React.Fragment>
                )) : '—' : counterpartId && counterpartName ? (
                  <Box component={RouterLink} to={applicationHref(counterpartRef || counterpartId)} sx={{ ...linkSx, '&:hover': { textDecoration: 'underline' } }}>
                    {counterpartName}
                  </Box>
                ) : (counterpartName || '—')}
              </TableCell>
              {!routesByPeer && <TableCell>{mixed ? '—' : viaMiddlewareLabel(row, appId, t)}</TableCell>}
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
 * the interfaces without a binding on the application. The tab's count stays the page's: distinct interfaces. A failed
 * read is said above the rows it may leave outdated.
 */
export default function ApplicationInterfacesTab({ appId, rows, loading, error, withheld = false, onRetry, interfaceHref, applicationHref }: {
  appId: string;
  rows: ApplicationInterfaceEntry[];
  loading: boolean;
  /** The read's error, if it failed: a refusal is said as such, anything else offers to try again. */
  error: unknown;
  /** The person's role closes the interfaces to them: nothing was read, and the tab says so as for a refused read. */
  withheld?: boolean;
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
  const failure = !error && !withheld ? null : withheld || (error as { response?: { status?: number } }).response?.status === 403
    ? <Typography sx={muted}>{t('workspace.application.interfaces.instances.withheld')}</Typography>
    : (
      <Alert severity="error" action={<Button color="inherit" size="small" onClick={onRetry}>{t('common:buttons.retry')}</Button>}>
        {t('workspace.application.interfaces.loadFailed')}
      </Alert>
    );
  if (failure && (withheld || rows.length === 0 || accessRefused(error))) return failure;
  if (rows.length === 0) return <Typography sx={muted}>{t('workspace.application.interfaces.noInterfaces')}</Typography>;

  return (
    <Stack spacing={3}>
      {failure}
      {groups.map((group, index) => (
        <Box key={group.key} component="section" aria-labelledby={`${titleId}-${index}`}>
          <Box component="h3" id={`${titleId}-${index}`} sx={{ m: 0, mb: 1.25, fontFamily: MONO_FONT_FAMILY, fontSize: 14, fontWeight: 500 }}>
            {group.deployment
              ? <DeploymentLabel deployment={group.deployment} />
              : t(`workspace.application.interfaces.instances.${group.key === NO_BINDING ? 'noBindingHere' : 'unknownDeployment'}`)}
          </Box>
          <Rows appId={appId} rows={group.rows} interfaceHref={interfaceHref} applicationHref={applicationHref} />
        </Box>
      ))}
    </Stack>
  );
}
