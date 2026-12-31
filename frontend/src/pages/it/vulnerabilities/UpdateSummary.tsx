import { Fragment } from 'react';
import { Box, IconButton, Link as MLink, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { useLocale } from '../../../i18n/useLocale';
import { getWithListContext } from '../../../lib/listContext';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { detailCloseButtonSx, detailDrawerBodySx, detailDrawerHeaderSx, listSx, quietSx } from './detailParts';
import { ExploitedBadge, SeverityCell } from './vulnerabilityTypes';
import { installedText, updateName, type VulnerabilityUpdate } from './VulnerabilityUpdates';

const K = 'pages.vulnerabilities.updates';
/** The most a page of the answer holds; the panel says when there are more. */
const SHOWN = 200;

/** The distinct CVE of the updates, by what they do of them (`GET /vulnerabilities/updates`). */
export type UpdateFigures = { cves: number; cves_closed: number; cves_partly_closed: number; cves_not_closed: number };
/** The totals that open in the list of the vulnerabilities, on what no update closes. */
export const UPDATE_OUTCOMES = ['partly_closed', 'not_closed'] as const;
export type UpdateOutcome = (typeof UPDATE_OUTCOMES)[number];

/**
 * "225 exploited. With the updates proposed: 184 would no longer be reported · 8 would remain on some of the servers ·
 * 33 would remain to handle or check": the last two open their CVE in the list. An estimate, before anything is installed.
 */
export function UpdateSummaryLine({ figures, exploitedOnly, onOpen }: { figures: UpdateFigures; exploitedOnly: boolean; onOpen: (outcome: UpdateOutcome) => void }) {
  const { t } = useTranslation('it');
  if (figures.cves === 0) return null;
  const open = (outcome: UpdateOutcome, text: string) => (
    <MLink component="button" type="button" underline="hover" onClick={() => onOpen(outcome)} sx={{ fontSize: 13, color: 'inherit', verticalAlign: 'baseline', '&:hover': { color: 'primary.main' } }}>{text}</MLink>
  );
  const parts = [
    figures.cves_closed > 0 && t(`${K}.summary.closed`, { count: figures.cves_closed }),
    figures.cves_partly_closed > 0 && open('partly_closed', t(`${K}.summary.partly`, { count: figures.cves_partly_closed })),
    figures.cves_not_closed > 0 && open('not_closed', t(`${K}.summary.open`, { count: figures.cves_not_closed })),
  ].filter(Boolean);
  return (
    <Typography component="div" data-testid="updates-summary" sx={{ fontSize: 13, color: 'kanap.text.primary' }}>
      <Box component="span" sx={exploitedOnly ? { color: 'kanap.orangeText', fontWeight: 500 } : { fontWeight: 500 }}>
        {t(`${K}.summary.${exploitedOnly ? 'exploited' : 'all'}`, { count: figures.cves })}
      </Box>
      {' '}
      {t(`${K}.summary.after`)}{' '}
      {parts.map((part, index) => <Fragment key={index}>{index > 0 && ' · '}{part}</Fragment>)}
    </Typography>
  );
}

/**
 * "Out of the alerts: 47 exploited vulnerabilities": what is exploited and in no figure of the updates, on the list.
 * `onRetry`: they could not be read, which must not look like "none".
 */
export function OutOfAlertsLine({ exploited, onOpen, onRetry }: { exploited: number; onOpen: () => void; onRetry?: () => void }) {
  const { t } = useTranslation(['it', 'common']);
  if (onRetry) {
    return (
      <Typography component="div" role="alert" data-testid="updates-out-of-alerts" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
        {t(`${K}.outOfAlerts.label`)} {t('pages.vulnerabilities.notVerified.unread')}{' · '}
        <MLink component="button" type="button" underline="hover" onClick={onRetry} sx={{ fontSize: 13, color: 'inherit', verticalAlign: 'baseline', '&:hover': { color: 'primary.main' } }}>
          {t('common:buttons.retry')}
        </MLink>
      </Typography>
    );
  }
  if (exploited === 0) return null;
  return (
    <Typography component="div" data-testid="updates-out-of-alerts" sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
      {t(`${K}.outOfAlerts.label`)}{' '}
      <MLink component="button" type="button" underline="hover" onClick={onOpen} sx={{ fontSize: 13, color: 'inherit', verticalAlign: 'baseline', '&:hover': { color: 'primary.main' } }}>
        {t(`${K}.outOfAlerts.exploited`, { count: exploited })}
      </MLink>
    </Typography>
  );
}

type Place = Pick<VulnerabilityUpdate, 'id' | 'technology' | 'software_of' | 'version' | 'installed_version' | 'servers' | 'server_names'> & {
  package: { release: string; name: string } | null;
  outcome: 'closed' | 'to_confirm' | 'left';
};
type PlacedCve = { cve_id: string; severity: string | null; cvss_score: number | null; exploited: boolean; updates: Place[] };

/** Of one of these numbers, the CVE left on Linux packages alone, which the list does not hold: each, and where it stays. */
export function UpdateCvesPanel({ outcome, exploitedOnly, params, refreshKey, onOpenCve, onClose }: {
  outcome: UpdateOutcome;
  exploitedOnly: boolean;
  /** The list's filters: the panel counts the same rows. */
  params: Record<string, unknown>;
  refreshKey: number;
  onOpenCve: (cveId: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const query = useQuery({
    queryKey: ['vulnerabilities', 'update-cves', outcome, params, refreshKey],
    queryFn: async () => (await getWithListContext<{ items: PlacedCve[]; total: number }>('/vulnerabilities/updates/cves', { ...params, outcome, on: 'packages', limit: SHOWN })).data,
    retry: false,
  });
  const partly = outcome === 'partly_closed';
  const nameOf = (place: Place) => {
    const name = place.package ? place.package.name : updateName({ technology: place.technology, software_of: place.software_of });
    if (!place.server_names[0]) return `${name} ${installedText(place, t)}`;
    const others = place.servers - 1;
    return `${t(`${K}.cves.place`, { name, server: place.server_names[0] })}${others > 0 ? ` + ${others.toLocaleString(locale)}` : ''}`;
  };
  const whereOf = ({ updates }: PlacedCve) => {
    const places = updates.filter((place) => place.outcome !== 'closed');
    // What is only to confirm is not said to be left: once for all of them, else beside each.
    const allToConfirm = places.every((place) => place.outcome === 'to_confirm');
    const names = Array.from(new Set(places.map((place) => (place.outcome === 'to_confirm' && !allToConfirm ? t(`${K}.cves.placeToConfirm`, { place: nameOf(place) }) : nameOf(place))))).join(', ');
    if (partly) return t(`${K}.cves.${allToConfirm ? 'leftToConfirm' : 'left'}`, { places: names });
    return allToConfirm ? `${names} · ${t(`${K}.cves.toConfirm`)}` : names;
  };
  const { data } = query;
  return (
    <>
      <Stack direction="row" alignItems="flex-start" justifyContent="space-between" sx={detailDrawerHeaderSx}>
        <Box sx={{ minWidth: 0, pt: '2px' }}>
          <Typography component="h2" sx={{ fontSize: 14, fontWeight: 500, color: 'kanap.text.primary', lineHeight: 1.3, minHeight: 18 }}>
            {data && t(`${K}.cves.${partly ? 'partly' : 'open'}${exploitedOnly ? 'Exploited' : ''}`, { count: data.total })}
          </Typography>
          <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary', mt: 0.5 }}>{t(`${K}.cves.onPackages`)}</Typography>
        </Box>
        <IconButton aria-label={t('pages.vulnerabilities.panel.close')} onClick={onClose} sx={detailCloseButtonSx}><CloseIcon fontSize="small" /></IconButton>
      </Stack>
      <Box sx={detailDrawerBodySx} data-testid="update-cves">
        {query.isError && <Typography role="alert" sx={quietSx}>{getApiErrorMessage(query.error, t, t(`${K}.cves.failed`))}</Typography>}
        {data && (
          <Box component="ul" sx={{ ...listSx, gap: '10px' }}>
            {data.items.map((cve) => (
              <li key={cve.cve_id}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <MLink component="button" type="button" underline="hover" onClick={() => onOpenCve(cve.cve_id)} sx={{ fontFamily: MONO_FONT_FAMILY, fontSize: 12, width: 130, textAlign: 'left', color: 'kanap.text.primary', '&:hover': { color: 'primary.main' } }}>
                    {cve.cve_id}
                  </MLink>
                  <SeverityCell severity={cve.severity} score={cve.cvss_score} />
                  {cve.exploited && !exploitedOnly && <ExploitedBadge row={cve} />}
                </Box>
                <Box sx={{ color: 'kanap.text.secondary', overflowWrap: 'anywhere' }}>{whereOf(cve)}</Box>
              </li>
            ))}
          </Box>
        )}
        {data && data.items.length < data.total && <Typography sx={{ ...quietSx, mt: 1 }}>{t(`${K}.detail.firstOnly`, { shown: data.items.length, count: data.total })}</Typography>}
      </Box>
    </>
  );
}
