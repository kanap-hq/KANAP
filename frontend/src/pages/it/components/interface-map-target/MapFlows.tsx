import { Box, Button, Link, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import TextTooltip from '../../../../components/workspace/TextTooltip';
import { companyLabels } from '../servedCompanies';
import { mappingHref, type FlowSides, type TargetMapFlow } from './targetMap';

type Named = { id: string; interface_reference: string; name: string };

const SHOWN_COMPANIES = 5;
const lineSx = { fontSize: 12, lineHeight: 1.35 } as const;
const base = 'pages.interfaceMap.flows';

/** What travels: the messages, each opening its mapping in a new tab, then the companies when a filter bears on them. `dense` in a card. */
export function FlowLines({ intf, flow, group, dense }: { intf?: Named; flow: TargetMapFlow; group?: string[]; dense?: boolean }) {
  const { t } = useTranslation(['it']);
  const companies = companyLabels(t, flow.companies ?? [], group);
  const hidden = companies.slice(SHOWN_COMPANIES);
  return (
    <>
      {flow.messages.length > 0 && (
        <Typography variant="body2" sx={dense ? lineSx : undefined}>
          {t(`${base}.messages`)}{' '}
          {flow.messages.map((message, i) => (
            <span key={message.id}>
              {i > 0 && ', '}
              {intf ? <Link component={RouterLink} to={mappingHref(intf, message.id)} target="_blank" rel="noopener" underline="hover">{message.name}</Link> : message.name}
            </span>
          ))}
        </Typography>
      )}
      {companies.length > 0 && (
        <Typography variant="body2" sx={dense ? lineSx : undefined}>
          {t(`${base}.companies`)} {companies.slice(0, SHOWN_COMPANIES).join(', ')}
          {hidden.length > 0 && <>{' '}<TextTooltip asChild title={hidden.join('\n')}><span tabIndex={0}>+{hidden.length}</span></TextTooltip></>}
        </Typography>
      )}
    </>
  );
}

/** What the application, or the deployment, of a node receives, sends and relays, by interface. */
export function ApplicationFlows({ sides, group }: { sides: FlowSides<Named>; group?: string[] }) {
  const { t } = useTranslation(['it']);
  const navigate = useNavigate();
  return (
    <>
      {sides.map(({ side, rows }) => (
        <Stack key={side} spacing={0.75}>
          <Typography variant="subtitle2">{t(`${base}.${side}`)}</Typography>
          {rows.map(({ intf, flow }) => (
            <Box key={intf.id}>
              <Button variant="text" size="small" onClick={() => navigate(`/it/interfaces/${intf.interface_reference || intf.id}/overview`)}
                sx={{ justifyContent: 'flex-start', textAlign: 'left', px: 0, minWidth: 0, height: 'auto' }}>
                {[intf.interface_reference, intf.name].filter(Boolean).join(' · ')}
              </Button>
              <FlowLines intf={intf} flow={flow} group={group} />
            </Box>
          ))}
        </Stack>
      ))}
    </>
  );
}
