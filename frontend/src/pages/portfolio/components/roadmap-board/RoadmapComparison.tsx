import React from 'react';
import { Box, Button, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDecimal } from '../../../../i18n/formatters';
import { useLocale } from '../../../../i18n/useLocale';
import { formatShortDate } from '../../../../lib/dateFormat';
import { proposalFacts } from './facts';
import type { Exploration, RoadmapResponse } from './types';
import { lostAccess, propose } from './useExploration';

const K = 'planning.board';
const E = K + '.explore';

// A version changes only on validation. The portfolio itself (effort, staff, dates,
// visibility) can change independently. Check the calculation shown before comparing.
function sameProposal(a: RoadmapResponse, b: RoadmapResponse) {
  const snapshot = (r: RoadmapResponse) => JSON.stringify([
    r.readsPersons, r.simulatedRequest, r.projects, r.missing, r.onHold, r.capacity, r.notCounted, r.idleTotal, r.excludedProjectIds ?? [],
  ]);
  return snapshot(a) === snapshot(b);
}

/** Mounted only on Compare. Recompute the reference once, shared by all three tables. */
export default function RoadmapComparison({ roadmap, input, tz, onOutdated, onLostAccess }: {
  roadmap: RoadmapResponse;
  input: Exploration;
  tz: string;
  onLostAccess: () => void;
  onOutdated: (reference: RoadmapResponse) => void;
}) {
  const { t } = useTranslation('portfolio');
  const locale = useLocale();
  const { settings } = input;
  const groups = [
    { field: 'maxParallel', values: [1, 2, 3] },
    { field: 'allowPause', values: [true, false] },
    { field: 'countBusinessEffort', values: [true, false] },
  ] as const;
  const comparison = useQuery({
    queryKey: ['roadmap-comparison', tz, input, roadmap.weekZero, roadmap.version?.number],
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const sameVersion = (r: RoadmapResponse) => r.weekZero === roadmap.weekZero && r.version?.number === roadmap.version?.number;
      const variants = await Promise.all(groups.map(async ({ field, values }) => Promise.all(values.map(async (value) => {
        if (settings[field] === value) return undefined;
        const variant = await propose({ ...input, settings: { ...settings, [field]: value } }, tz, signal);
        return sameVersion(variant) ? proposalFacts(variant) : null;
      }))));
      // Check the reference last, including changes made while a variant was running.
      const baseline = await propose(input, tz, signal);
      if (!sameVersion(baseline) || !sameProposal(baseline, roadmap) || variants.some((table) => table.includes(null))) {
        return { outdated: baseline };
      }
      const current = proposalFacts(baseline);
      return { tables: variants.map((table) => table.map((facts) => facts ?? current)) };
    },
  });
  React.useEffect(() => {
    if (lostAccess(comparison.error)) onLostAccess();
    else if (comparison.data?.outdated) onOutdated(comparison.data.outdated);
  }, [comparison.data, comparison.error, onOutdated, onLostAccess]);
  return (
    <>
      <Box className="rp-head"><Box component="h2" className="rp-title">{t(E + '.compareTitle')}</Box></Box>
      {comparison.isPending && <Typography className="rp-text" role="status">{t('common:status.loading')}</Typography>}
      {comparison.isError && (
        <Box className="rp-text" role="alert">
          {t(E + '.compareFailed')}
          <Button variant="action" onClick={() => void comparison.refetch()}>{t('common:buttons.retry')}</Button>
        </Box>
      )}
      {comparison.data?.tables?.map((group, i) => {
        const { field, values } = groups[i];
        const title = t(K + '.settings.' + field);
        const columns = group.map((facts) => [
          formatShortDate(facts.end, locale, { empty: t(K + '.facts.end.noDate') }),
          facts.weeks == null ? '–' : formatDecimal(facts.weeks, locale, 1),
          t(E + '.held', { held: facts.held, total: facts.deadlines }),
          facts.paused,
          formatDecimal(facts.idle, locale, 1),
        ]);
        const labels = [t(K + '.facts.end.title'), t(E + '.duration'), t(E + '.deadlines'), t(E + '.paused'), t(E + '.idle')];
        return (
          <React.Fragment key={field}>
            <Typography component="h3" className="rp-section">{title}</Typography>
            <Table aria-label={title} size="small" sx={(theme) => ({
              '&& .MuiTableCell-root': { px: '3px', overflowWrap: 'normal' },
              '&& .rp-num': { whiteSpace: 'normal', minWidth: '50px', overflowWrap: 'normal' },
              // The end date stays on one line: the label beside it wraps instead.
              '&& .rp-date': { whiteSpace: 'nowrap' },
              '& [aria-current=true], & .current': { bgcolor: theme.palette.kanap.pill.bg, fontWeight: 500 },
            })}>
              <TableHead>
                <TableRow>
                  <TableCell />
                  {values.map((value, j) => (
                    <TableCell key={j} className="rp-num" aria-current={settings[field] === value}>
                      {typeof value === 'boolean' ? t(K + (value ? '.settings.yes' : '.settings.no')) : value}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {labels.map((label, r) => (
                  <TableRow key={label}>
                    <TableCell component="th" scope="row">{label}</TableCell>
                    {columns.map((col, j) => (
                      <TableCell key={j} className={`rp-num${r === 0 ? ' rp-date' : ''}${settings[field] === values[j] ? ' current' : ''}`}>{col[r]}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </React.Fragment>
        );
      })}
    </>
  );
}
