import { Fragment, useEffect, useRef } from 'react';
import { Box, Button, IconButton, Link as MLink, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { MONO_FONT_FAMILY } from '../../../config/ThemeContext';
import { useLocale } from '../../../i18n/useLocale';
import { getWithListContext } from '../../../lib/listContext';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { detailCloseButtonSx, detailDrawerBodySx, detailDrawerHeaderSx, listSx, quietSx } from './detailParts';
import { ExploitedBadge, SeverityCell } from './vulnerabilityTypes';
import { installedText, updateName, type VulnerabilityUpdate } from './VulnerabilityUpdates';

const K = 'pages.vulnerabilities.updates';
/** The most a page of the answer holds; the panel loads the next ones on demand. */
const SHOWN = 200;

/** The distinct CVE of the updates, and those the updates would leave (`GET /vulnerabilities/updates`). */
export type UpdateFigures = { cves: number; cves_partly_closed: number; cves_not_closed: number };
/** The totals that open in the list of the vulnerabilities, on what no update closes. */
export const UPDATE_OUTCOMES = ['partly_closed', 'not_closed'] as const;
export type UpdateOutcome = (typeof UPDATE_OUTCOMES)[number];

/**
 * "225 exploited · 8 fixable in part · 33 to handle separately": the last two open their
 * CVE in the list. An estimate, before anything is installed.
 */
export function UpdateSummaryLine({ figures, exploitedOnly, onOpen }: { figures: UpdateFigures; exploitedOnly: boolean; onOpen: (outcome: UpdateOutcome) => void }) {
  const { t } = useTranslation('it');
  if (figures.cves === 0) return null;
  const open = (outcome: UpdateOutcome, text: string) => (
    <MLink component="button" type="button" underline="hover" onClick={() => onOpen(outcome)} sx={{ fontSize: 13, color: 'inherit', verticalAlign: 'baseline', '&:hover': { color: 'primary.main' } }}>{text}</MLink>
  );
  const parts = [
    figures.cves_partly_closed > 0 && open('partly_closed', t(`${K}.summary.partly`, { count: figures.cves_partly_closed })),
    figures.cves_not_closed > 0 && open('not_closed', t(`${K}.summary.open`, { count: figures.cves_not_closed })),
  ].filter(Boolean);
  return (
    <Typography component="div" data-testid="updates-summary" sx={{ fontSize: 13, color: 'kanap.text.primary' }}>
      <Box component="span" sx={exploitedOnly ? { color: 'kanap.orangeText', fontWeight: 500 } : { fontWeight: 500 }}>
        {t(`${K}.summary.${exploitedOnly ? 'exploited' : 'all'}`, { count: figures.cves })}
      </Box>
      {parts.map((part, index) => <Fragment key={index}>{' · '}{part}</Fragment>)}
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
export function UpdateCvesPanel({ outcome, exploitedOnly, covered, params, refreshKey, onOpenCve, onClose }: {
  outcome: UpdateOutcome;
  exploitedOnly: boolean;
  /** A CVE is open in its place: the panel keeps what it loaded, and gives the focus back to that CVE. */
  covered: boolean;
  /** The list's filters: the panel counts the same rows. */
  params: Record<string, unknown>;
  refreshKey: number;
  onOpenCve: (cveId: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const list = useInfiniteQuery({
    queryKey: ['vulnerabilities', 'update-cves', outcome, params],
    queryFn: async ({ pageParam }) => (await getWithListContext<{ items: PlacedCve[]; total: number }>('/vulnerabilities/updates/cves', { ...params, outcome, on: 'packages', limit: SHOWN, offset: pageParam })).data,
    initialPageParam: 0,
    getNextPageParam: ({ items, total }, _pages, offset) => (items.length > 0 && offset + items.length < total ? offset + items.length : undefined),
    retry: false,
    gcTime: 0,
  });
  // After a decision, every page loaded is read again: the place in the list is kept.
  const { refetch } = list;
  const read = useRef(refreshKey);
  useEffect(() => {
    if (read.current === refreshKey) return;
    read.current = refreshKey;
    void refetch();
  }, [refreshKey, refetch]);
  const opened = useRef<HTMLElement | null>(null);
  useEffect(() => { if (!covered) opened.current?.focus(); }, [covered]);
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
  // A vulnerability published or closed between two pages moves them: each is shown once.
  const cves = Array.from(new Map((list.data?.pages ?? []).flatMap(({ items }) => items).map((cve) => [cve.cve_id, cve])).values());
  const total = list.data?.pages[list.data.pages.length - 1].total;
  return (
    <>
      <Stack direction="row" alignItems="flex-start" justifyContent="space-between" sx={detailDrawerHeaderSx}>
        <Box sx={{ minWidth: 0, pt: '2px' }}>
          <Typography component="h2" sx={{ fontSize: 14, fontWeight: 500, color: 'kanap.text.primary', lineHeight: 1.3, minHeight: 18 }}>
            {total != null && t(`${K}.cves.${partly ? 'partly' : 'open'}${exploitedOnly ? 'Exploited' : ''}`, { count: total })}
          </Typography>
          <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary', mt: 0.5 }}>{t(`${K}.cves.onPackages`)}</Typography>
        </Box>
        <IconButton aria-label={t('pages.vulnerabilities.panel.close')} onClick={onClose} sx={detailCloseButtonSx}><CloseIcon fontSize="small" /></IconButton>
      </Stack>
      <Box sx={detailDrawerBodySx} data-testid="update-cves">
        {total != null && (
          <Box component="ul" sx={{ ...listSx, gap: '10px' }}>
            {cves.map((cve) => (
              <li key={cve.cve_id}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <MLink component="button" type="button" underline="hover" onClick={(event) => { opened.current = event.currentTarget; onOpenCve(cve.cve_id); }} sx={{ fontFamily: MONO_FONT_FAMILY, fontSize: 12, width: 130, textAlign: 'left', color: 'kanap.text.primary', '&:hover': { color: 'primary.main' } }}>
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
        {list.hasNextPage && total != null && <Typography sx={{ ...quietSx, mt: 1 }}>{t(`${K}.detail.firstOnly`, { shown: cves.length, count: total })}</Typography>}
        {list.isError && <Typography role="alert" sx={{ ...quietSx, mt: 1 }}>{getApiErrorMessage(list.error, t, t(`${K}.cves.failed`))}</Typography>}
        {(list.hasNextPage || list.isError) && (
          <Button size="small" variant="text" sx={{ mt: 1 }} disabled={list.isFetching} onClick={() => { void (list.hasNextPage && !list.isRefetchError ? list.fetchNextPage() : refetch()); }}>
            {t(list.isFetching ? 'common:status.loading' : list.isError ? 'common:buttons.retry' : 'common:buttons.loadMore')}
          </Button>
        )}
      </Box>
    </>
  );
}
