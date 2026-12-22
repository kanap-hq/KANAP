import React from 'react';
import { Box, Button, MenuItem, Select, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../../api';
import KanapDialog from '../../../../components/design/KanapDialog';
import { useLocale } from '../../../../i18n/useLocale';
import { compactSelectMenuProps, drawerMenuItemSx, drawerSelectSx } from '../../../../theme/formSx';
import { formatDay, toDay } from './geometry';
import type { Exploration, RoadmapSettingsValue } from './types';
import { roadmapPath, useRoadmapScope } from './useRoadmap';
import { formatDateInWords } from '../../../../lib/dateFormat';

interface History {
  versions: { number: number; savedAt: string; author: string | null }[];
  snapshot: {
    number: number;
    settings: RoadmapSettingsValue;
    projects: { id: string; ref: string; name: string; start: string | null; end: string | null; currentEnd: string | null }[];
  } | null;
}

const K = 'planning.board.versions';
const S = 'planning.board.settings';

export default function RoadmapVersions({ close, simulate }: { close: () => void; simulate: (input: Exploration) => void }) {
  const { t } = useTranslation('portfolio');
  const locale = useLocale();
  const scope = useRoadmapScope();
  const [version, select] = React.useState<number>();
  const [lateOnly, setLateOnly] = React.useState(false);
  const query = useQuery({
    queryKey: ['roadmap-versions', scope, version],
    queryFn: async ({ signal }) => (await api.get<History>(roadmapPath + '/versions', { params: { version }, signal })).data,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const snapshot = query.data?.snapshot;
  const day = (date: string | null) => date ? formatDay(toDay(date), locale) : '–';
  const date = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const yesNo = (enabled: boolean) => t(S + (enabled ? '.yes' : '.no'));
  const rows = snapshot?.projects.map((p, index) => ({
    ...p, rank: index + 1, late: !!p.currentEnd && !!p.end && p.currentEnd > p.end,
  })) ?? [];
  const delayed = rows.filter((p) => p.late);
  return (
    <KanapDialog open title={t(K + '.title')} sx={{ maxWidth: 920 }} onClose={close}
      saveLabel={t(K + '.resume')} saveDisabled={!rows.length || query.isFetching || query.isError}
      onSave={() => {
        if (!snapshot) return;
        const rank = snapshot.projects.map((p) => p.id);
        close();
        simulate({ rank, settings: snapshot.settings, slots: rank, removed: [] });
      }}>
      {query.isPending ? <Box role="status">{t('common:status.loading')}</Box>
        : query.isError || !snapshot ? <Box role="alert">{t(K + '.failed')}</Box>
        : <Stack spacing={1.5}>
          <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1}>
            <Select value={snapshot.number} size="small" sx={drawerSelectSx} MenuProps={compactSelectMenuProps}
              inputProps={{ 'aria-label': t(K + '.title') }}
              onChange={(e) => { select(Number(e.target.value)); setLateOnly(false); }}>
              {query.data.versions.map((v, i) => (
                <MenuItem key={v.number} value={v.number} sx={drawerMenuItemSx}>
                  {v.number === 0 ? t(K + '.before') : t(K + (i ? '.number' : '.active'), { number: v.number })}
                  {' · '}{formatDateInWords(date, new Date(v.savedAt), locale)}{v.author && ' · ' + v.author}
                </MenuItem>
              ))}
            </Select>
            <Button variant="action" sx={{ ml: 'auto' }} disabled={!delayed.length} aria-pressed={lateOnly}
              onClick={() => setLateOnly(!lateOnly)}>
              {lateOnly ? t(K + '.all') : t(K + '.later', { total: delayed.length })}
            </Button>
          </Stack>
          <Box sx={{ fontSize: 13, color: 'text.secondary' }}>
            {t(S + '.maxParallel')} {snapshot.settings.maxParallel} · {t(S + '.allowPause')} {yesNo(snapshot.settings.allowPause)}
            {' · '}{t(S + '.countBusinessEffort')} {yesNo(snapshot.settings.countBusinessEffort)}
          </Box>
          <TableContainer sx={{ maxHeight: '48vh' }}>
            <Table stickyHeader size="small" aria-label={t(K + '.title')}>
              <TableHead><TableRow>
                {['rank', 'project', 'start', 'end', 'currentEnd'].map((key) => (
                  <TableCell key={key} sx={{ bgcolor: 'kanap.bg.primary' }}>{t(K + '.' + key)}</TableCell>
                ))}
              </TableRow></TableHead>
              <TableBody>
                {(lateOnly ? delayed : rows).map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{p.rank}</TableCell>
                    <TableCell>{p.ref} {p.name}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{day(p.start)}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{day(p.end)}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap', fontWeight: p.late ? 600 : 400 }}>
                      {day(p.currentEnd)}{p.late && ' ↗'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          <Box sx={{ fontSize: 13, color: 'text.secondary' }}>{t(K + (rows.length ? '.hint' : '.empty'))}</Box>
        </Stack>}
    </KanapDialog>
  );
}
