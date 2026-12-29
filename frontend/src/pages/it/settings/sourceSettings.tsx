import React from 'react';
import { Box } from '@mui/material';
import { useTheme, type Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { StatusDot } from '../../../components/design';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortDateTime } from '../../../lib/dateFormat';
import { metricStripSx } from '../../../theme/stripSx';
import type { NetboxStatus } from '../../../api/endpoints/netbox';
import { syncResultColor, useRelativeLabel } from '../netbox/netboxText';

/** The look the tabs of Netbox and GLPI share: the strip of the last run and the tables of matches. */
export const sourceSettingsSx = (theme: Theme) => ({
  ...metricStripSx(theme),
  '& .kanap-table': { width: '100%', borderCollapse: 'collapse' },
  '& .kanap-table th': {
    fontSize: 12, fontWeight: 500, color: theme.palette.kanap.text.tertiary,
    textAlign: 'left', p: '6px 8px',
    borderBottom: `1px solid ${theme.palette.kanap.border.default}`,
  },
  '& .kanap-table td': {
    fontSize: 13, fontWeight: 400, color: theme.palette.kanap.text.primary,
    p: '8px 8px', borderBottom: `1px solid ${theme.palette.kanap.border.soft}`,
    verticalAlign: 'middle',
  },
  '& .kanap-table tr:hover td': { bgcolor: theme.palette.action.hover },
  // Charter: no teal on table cell text. Links stay neutral at rest, underline on hover.
  '& .kanap-table td a': { color: 'inherit', textDecoration: 'none' },
  '& .kanap-table td a:hover': { textDecoration: 'underline' },
  '& .kanap-muted': { color: theme.palette.kanap.text.tertiary },
  '& .kanap-subhead': { fontSize: 12, fontWeight: 500, color: theme.palette.kanap.text.tertiary, mb: 0.5 },
  // Every mapping table gets the same column geometry.
  '& .kanap-map-table': { maxWidth: 860 },
  '& .kanap-map-table col.name': { width: '42%' },
  '& .kanap-map-table col.count': { width: '22%' },
  '& .kanap-map-table col.target': { width: '36%' },
});

type LastRun = Pick<NetboxStatus['sync'], 'status' | 'trigger' | 'started_at' | 'finished_at' | 'duration_ms'>;

/** Single full-width strip: when the last run happened, how it was started, how long it took and its result. */
export function LastRunStrip({ label, run, notes, children }: { label: string; run: LastRun; /** Under the result: why it failed, what it could not say. */ notes: ReadonlyArray<string | null | undefined>; children?: React.ReactNode }) {
  const { t } = useTranslation(['it']);
  const theme = useTheme();
  const locale = useLocale();
  const relative = useRelativeLabel();
  const lastAt = run.finished_at || run.started_at;
  return (
    <Box className="kanap-strip">
      <Box className="kanap-strip-group">
        <Box component="span" className="kanap-strip-label">{label}</Box>
        <Box component="span" className="kanap-strip-val">
          {lastAt ? (relative(lastAt) || formatShortDateTime(lastAt, locale)) : t('pages.netbox.strip.never')}
        </Box>
        {lastAt ? <Box component="span" className="kanap-strip-sub">{formatShortDateTime(lastAt, locale)}</Box> : null}
      </Box>
      <Box className="kanap-strip-group">
        <Box component="span" className="kanap-strip-label">{t('pages.netbox.strip.trigger')}</Box>
        <Box component="span" className="kanap-strip-val">{run.trigger ? t(`pages.netbox.trigger.${run.trigger}`) : '—'}</Box>
      </Box>
      <Box className="kanap-strip-group">
        <Box component="span" className="kanap-strip-label">{t('pages.netbox.strip.duration')}</Box>
        <Box component="span" className="kanap-strip-val">
          {run.duration_ms != null
            ? t('pages.netbox.strip.seconds', { count: Math.max(1, Math.round(run.duration_ms / 1000)) })
            : '—'}
        </Box>
      </Box>
      <Box className="kanap-strip-group">
        <Box component="span" className="kanap-strip-label">{t('pages.netbox.strip.result')}</Box>
        <Box component="span" className="kanap-strip-val">
          <StatusDot color={syncResultColor(run.status, theme.palette.mode)} />
          {t(`pages.netbox.syncStatus.${run.status}`)}
        </Box>
        {notes.filter(Boolean).map((note) => <Box key={note} component="span" className="kanap-strip-sub">{note}</Box>)}
      </Box>
      {children}
    </Box>
  );
}
