import React from 'react';
import { Box, Button, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDecimal } from '../../../../i18n/formatters';
import { useLocale } from '../../../../i18n/useLocale';
import { proposalFacts } from './facts';
import type { Exploration, RoadmapResponse } from './types';
import { propose } from './useExploration';

const K = 'planning.board';
const E = K + '.explore';

/** Mounted only on Compare. The current column is the displayed proposal in all three tables. */
export default function RoadmapComparison({ roadmap, input, tz }: {
  roadmap: RoadmapResponse;
  input: Exploration;
  tz: string;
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
      const current = proposalFacts(roadmap);
      return Promise.all(groups.map(async ({ field, values }) => Promise.all(values.map(async (value) => {
        if (settings[field] === value) return current;
        const variant = await propose({ ...input, settings: { ...settings, [field]: value } }, tz, signal);
        if (variant.weekZero !== roadmap.weekZero || variant.version?.number !== roadmap.version?.number) return null;
        return proposalFacts(variant);
      }))));
    },
  });
  const date = new Intl.DateTimeFormat(locale, { year: '2-digit', month: 'numeric', day: 'numeric', timeZone: 'UTC' });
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
      {comparison.data?.some((group) => group.includes(null)) ? (
        <Typography className="rp-text" role="alert">{t(E + '.outdated')}</Typography>
      ) : comparison.data?.map((group, i) => {
        const { field, values } = groups[i];
        const title = t(K + '.settings.' + field);
        const columns = group.map((facts) => !facts ? [] : [
          facts.end ? date.format(new Date(facts.end)) : t(K + '.facts.end.noDate'),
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
              '&& .MuiTableCell-root': { px: '3px', overflowWrap: 'anywhere' },
              '&& .rp-num': { whiteSpace: 'normal', minWidth: '50px', overflowWrap: 'normal' },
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
                      <TableCell key={j} className={settings[field] === values[j] ? 'rp-num current' : 'rp-num'}>{col[r]}</TableCell>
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
