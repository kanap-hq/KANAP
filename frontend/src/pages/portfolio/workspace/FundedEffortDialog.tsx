import React from 'react';
import { Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { KanapDialog } from '../../../components/design';
import { recordHistoryQueryKey } from '../../../components/history/recordHistoryTabKey';
import { DASH, refOf } from '../../../components/workspace/relations/helpers';
import { formatAmount, formatDecimal } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import { viewerTimeZone } from '../../../lib/viewerTimeZone';
import { effortTabSx } from './project/effortTabSx';
import { percentText } from './CostLinesSection';
import { COSTS_QUERY_KEY, type CostLine, type CostShare } from './costsTypes';
import { parseTargetDays, type EffortType, type FundedEffortPreview } from './fundedEffort';

type Props = {
  projectId: string;
  line: CostLine;
  currency: string;
  person: { id: string; name: string };
  onClose: () => void;
  onApplied: () => void;
};

export default function FundedEffortDialog({ projectId, line, currency, person, onClose, onApplied }: Props) {
  const { t } = useTranslation('portfolio', { keyPrefix: 'workspace.costs.funding' });
  const locale = useLocale();
  const client = useQueryClient();
  const url = `/portfolio/projects/${projectId}/costs/lines/${line.id}/effort`;
  const [preview, setPreview] = React.useState<FundedEffortPreview>();
  const [type, setType] = React.useState<EffortType>();
  const [input, setInput] = React.useState<string>();
  const [pending, setPending] = React.useState(true);
  const [refresh, setRefresh] = React.useState(0);
  const [failed, setFailed] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const locked = React.useRef(false);
  const target = input === undefined ? undefined : parseTargetDays(input);
  const invalid = input !== undefined && target == null;

  React.useEffect(() => {
    if (invalid) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await api.post<FundedEffortPreview>(url + '/preview', {
          user_id: person.id, effort_type: type, target_days: target,
        }, { signal: controller.signal, params: { tz: viewerTimeZone() } });
        if (!controller.signal.aborted) setPreview(data);
      } catch {
        if (!controller.signal.aborted) { setFailed(true); setPreview(undefined); }
      } finally {
        if (!controller.signal.aborted) setPending(false);
      }
    }, input === undefined ? 0 : 300);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [url, type, input, target, invalid, person.id, refresh]);

  const readOnly = preview?.blockers.includes('read_only');
  const current = preview && !pending && !invalid && !failed;
  const apply = async () => {
    if (!current || !preview.can_apply || preview.target_days == null || locked.current) return;
    locked.current = true;
    setSaving(true);
    try {
      const { data } = await api.post<FundedEffortPreview>(url + '/apply', {
        user_id: person.id, effort_type: preview.effort_type, target_days: preview.target_days,
        revision: preview.revision,
      }, { params: { tz: viewerTimeZone() } });
      if (!data.applied) { setPreview(data); return; }
      await Promise.all([
        COSTS_QUERY_KEY, ['project-effort-allocations', projectId], ['portfolio-project'],
        ['portfolio-projects'], ['portfolio', 'planning', 'roadmap'], ['roadmap-comparison'],
        recordHistoryQueryKey('portfolio_projects', projectId),
      ].map(queryKey => client.invalidateQueries({ queryKey })));
      onApplied();
    } catch {
      setFailed(true);
      setPreview(undefined);
    } finally {
      locked.current = false;
      setSaving(false);
    }
  };

  const days = (n: number | null) => n == null ? DASH : formatDecimal(n, locale, 2);
  const share = (s: CostShare | null) => s == null ? t('defaultShare')
    : 'pct' in s ? percentText(s.pct, locale) : formatAmount(s.amount, locale) + ' ' + currency;
  const monthName = new Intl.DateTimeFormat(locale, { month: 'short' });
  return (
    <KanapDialog open sx={{ maxWidth: 680 }} title={t('compare')} subtitle={[person.name, refOf('budget', line.item_number), line.product_name].filter(Boolean).join(' · ')}
      onClose={() => { if (!locked.current) onClose(); }} onSave={apply}
      showSave={!!preview && !readOnly} saveDisabled={!current || !preview?.can_apply} saveLoading={saving} saveLabel={t('apply')}>
      {failed && <Typography role="alert" color="error">{t('failed')}</Typography>}
      {!preview && pending && <Typography role="status">{t('loading')}</Typography>}
      {preview && <Stack spacing={2} sx={effortTabSx}>
        {preview.effort_types.length > 1 && <TextField select size="small" label={t('effort')} disabled={saving}
          value={preview.effort_type} onChange={event => {
            if (event.target.value === preview.effort_type) return;
            setPending(true); setInput(undefined); setPreview(undefined); setType(event.target.value as EffortType);
          }}>
          {preview.effort_types.map(k => <MenuItem key={k} value={k}>{t(k)}</MenuItem>)}
        </TextField>}
        <table className="kanap-table">
          <thead><tr><th>{t('source')}</th><th className="r">{t('purchased')}</th><th className="r">{t('share')}</th><th className="r">{t('funded')}</th></tr></thead>
          <tbody>{preview.years.map(y => <tr key={y.year}>
            <td>
              {y.year}{y.label && ' · ' + y.label}
              {y.reason ? <Typography variant="body2">{t(y.reason)}</Typography> : y.basis && (
                <Box component="details">
                  <summary>{t(y.basis)}</summary>
                  {y.months.map(m => <Box key={m.month}>{monthName.format(new Date(y.year, m.month - 1, 1))} · {days(m.funded_days)}</Box>)}
                </Box>
              )}
            </td>
            <td className="r">{days(y.purchased_days)}</td>
            <td className="r">{share(y.share)}</td>
            <td className="r">{days(y.funded_days)}</td>
          </tr>)}</tbody>
        </table>
        {preview.other_projects.length > 0 && <Box component="details">
          <summary>{t('otherProjects')}</summary>
          {preview.other_projects.map(p => <Typography variant="body2" key={p.id}>
            {refOf('project', p.item_number)} · {p.name} · {p.years.map(y => y.year + ' ' + share(y.share)).join(', ')}
          </Typography>)}
        </Box>}
        <Typography variant="body2">{t('summary', { planned: days(preview.planned_days), logged: days(preview.logged_days), funded: days(preview.funded_days) })}</Typography>
        {preview.warnings.filter(w => w !== 'default_share' && w !== 'manual' && (current || w !== 'rounding')).map(w =>
          <Typography key={w} variant="body2">{t(w)}</Typography>)}
        {!readOnly && <TextField size="small" label={t('target')} disabled={saving}
          value={input ?? (preview.target_days == null ? '' : preview.target_days.toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 2 }))}
          inputProps={{ inputMode: 'decimal' }} error={invalid} helperText={invalid ? t('invalid') : undefined}
          onChange={e => { setInput(e.target.value); setPending(true); }}
        />}
        {current && preview.after_days != null && !readOnly && <>
          <table className="kanap-table">
            <thead><tr><th>{t(preview.effort_type)}</th><th className="r">{t('before')}</th><th className="r">{t('after')}</th><th className="r">{t('remainingDelta')}</th></tr></thead>
            <tbody>{preview.members.map(m => <tr key={m.user_id}>
              <td>{m.name}</td>
              <td className="r">{days(m.before_days)} · {percentText(m.before_pct, locale)}</td>
              <td className="r">{days(m.after_days)} · {m.after_pct == null ? DASH : percentText(m.after_pct, locale)}</td>
              <td className="r">{m.remaining_delta_days == null ? DASH : new Intl.NumberFormat(locale, {
                signDisplay: 'exceptZero', maximumFractionDigits: 2,
              }).format(m.remaining_delta_days)}</td>
            </tr>)}</tbody>
            <tfoot><tr><td>{t('total')}</td><td className="r">{days(preview.before_days)}</td><td className="r">{days(preview.after_days)}</td><td /></tr></tfoot>
          </table>
          {preview.can_apply && <Typography variant="body2">{t(preview.mode === 'auto' ? 'manual' : 'availability')}</Typography>}
        </>}
        {pending && !invalid && <Typography role="status">{t('loading')}</Typography>}
        {current && preview.blockers.includes('stale') && (
          <Button variant="action" onClick={() => { setPending(true); setRefresh(n => n + 1); }}>{t('refresh')}</Button>
        )}
        {current && preview.blockers.map(b => <Typography variant="body2" role="status" key={b}>{t(b)}</Typography>)}
      </Stack>}
    </KanapDialog>
  );
}
