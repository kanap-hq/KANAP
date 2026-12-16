import React from 'react';
import { IconButton, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { MONO_FONT_FAMILY } from '../../../../config/ThemeContext';
import { environmentLabel } from '../../../../utils/applicationEnvironments';
import { legTypeLabel } from '../../../../utils/interfaceLegType';
import { instanceLabel, type ConnectionLinkUsage, type InterfaceLinksReading } from './connectionInterfaceLinks';
import UsageDeployments from './UsageDeployments';

type Props = InterfaceLinksReading & {
  canManage: boolean;
  unlinkingLinkId: string | null;
  onUnlink: (linkId: string, bindingId: string) => void;
  onLink: () => void;
};

const headSx = { fontSize: 11, fontWeight: 500, color: 'kanap.text.tertiary' } as const;
const note = (text: string, color = 'kanap.text.tertiary') => <Typography sx={{ fontSize: 13, color }}>{text}</Typography>;

/**
 * The interface links of a connection on the interface model: one entry per physical link with its usages
 * (interface, leg, instance, attachment, the two real deployments). A link held by a shared configuration is
 * read here only: it is changed in the Environments tab of its interfaces.
 */
export default function ConnectionInterfaceLinksTable({ data, loading, failed, canManage, unlinkingLinkId, onUnlink, onLink }: Props) {
  const { t } = useTranslation(['it', 'common']);
  const navigate = useNavigate();
  if (failed) return note(t('messages.loadLinkedInterfacesFailed'), 'error.main');
  if (!data) return loading ? note(t('common:status.loading')) : null;
  if (data.withheld) return note(t('workspace.application.interfaces.instances.withheld'));
  if (data.items.length === 0) {
    return (
      <Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>
        {t('workspace.connection.overview.noLinkedBindings')}{' '}
        {canManage && (
          <Typography component="span" onClick={onLink} sx={{ fontSize: 13, color: 'kanap.teal', cursor: 'pointer', textDecoration: 'underline' }}>
            {t('workspace.connection.overview.linkBinding')}
          </Typography>
        )}
      </Typography>
    );
  }
  const interfacePath = (usage: ConnectionLinkUsage, tab: string) => `/it/interfaces/${usage.interface_reference || usage.interface_id}/${tab}`;
  const actionSx = { color: 'kanap.text.tertiary', '&:hover': { color: 'kanap.text.primary', bgcolor: 'transparent' } } as const;
  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell sx={headSx}>{t('workspace.connection.interfaces.interface')}</TableCell>
          <TableCell sx={headSx}>{t('workspace.connection.overview.leg')}</TableCell>
          <TableCell sx={headSx}>{t('workspace.interface.instances.instance')}</TableCell>
          <TableCell sx={headSx}>{t('workspace.interface.instances.attachment')}</TableCell>
          <TableCell sx={headSx}>{t('workspace.interface.instances.deployments')}</TableCell>
          <TableCell align="right" sx={{ width: 36, p: 0 }} />
        </TableRow>
      </TableHead>
      <TableBody>
        {data.items.map((link) => {
          const shared = link.owner === 'shared_config';
          return (
            <React.Fragment key={link.id}>
              {shared && link.usages.length > 0 && (
                <TableRow>
                  <TableCell colSpan={6} sx={{ fontSize: 12, color: 'kanap.text.tertiary', pt: 1.25 }}>
                    {t('workspace.connection.interfaceLinks.sharedConfiguration', { count: link.usage_count })}
                  </TableCell>
                </TableRow>
              )}
              {/* A shared configuration no instance uses keeps its link: one line, nothing to do here. */}
              {shared && link.usages.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
                    {t('workspace.connection.interfaceLinks.sharedConfigurationUnused')}
                  </TableCell>
                </TableRow>
              )}
              {link.usages.map((usage) => (
                <TableRow
                  key={`${link.id}:${usage.interface_binding_id}`}
                  hover
                  sx={{
                    cursor: 'pointer',
                    '& .row-action': { opacity: 0, transition: 'opacity 120ms ease' },
                    '&:hover .row-action, & .row-action:focus-visible': { opacity: 1 },
                  }}
                  onClick={() => navigate(interfacePath(usage, shared ? 'environments' : 'overview'))}
                >
                  <TableCell sx={{ fontSize: 13 }}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography component="span" sx={{ fontSize: 12, fontFamily: MONO_FONT_FAMILY, color: 'kanap.text.secondary' }}>
                        {usage.interface_reference || usage.interface_code}
                      </Typography>
                      <Typography component="span" sx={{ fontSize: 13 }}>{usage.interface_name}</Typography>
                    </Stack>
                  </TableCell>
                  <TableCell sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{legTypeLabel(t, usage.leg_type)}</TableCell>
                  <TableCell sx={{ fontSize: 13 }}>{instanceLabel(t, usage)}</TableCell>
                  <TableCell sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{environmentLabel((key) => t(key), usage.environment)}</TableCell>
                  <TableCell><UsageDeployments usage={usage} /></TableCell>
                  <TableCell align="right" sx={{ p: 0, width: 36 }}>
                    {shared ? (
                      <TextTooltip asChild title={t('workspace.connection.interfaceLinks.changeInEnvironments')}>
                        <IconButton
                          className="row-action"
                          size="small"
                          aria-label={t('workspace.connection.interfaceLinks.changeInEnvironments')}
                          onClick={(e) => { e.stopPropagation(); navigate(interfacePath(usage, 'environments')); }}
                          sx={actionSx}
                        >
                          <EditOutlinedIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      </TextTooltip>
                    ) : canManage && (
                      <TextTooltip asChild title={t('workspace.connection.overview.unlink')}>
                        <IconButton
                          className="row-action"
                          size="small"
                          aria-label={t('workspace.connection.overview.unlinkBinding')}
                          disabled={unlinkingLinkId === link.id}
                          onClick={(e) => { e.stopPropagation(); onUnlink(link.id, usage.interface_binding_id); }}
                          sx={{ ...actionSx, '&:hover': { color: 'kanap.danger', bgcolor: 'transparent' } }}
                        >
                          <LinkOffIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      </TextTooltip>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </React.Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}
