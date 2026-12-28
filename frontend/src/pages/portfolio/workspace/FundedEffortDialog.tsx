import React from 'react';
import { Box, Button, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { KanapDialog } from '../../../components/design';
import { recordHistoryQueryKey } from '../../../components/history/recordHistoryTabKey';
import InfoHint from '../../../components/workspace/InfoHint';
import { DASH, refOf, pathOf } from '../../../components/workspace/relations/helpers';
import { formatAmount, formatDecimal } from '../../../i18n/formatters';
import { compactToggleGroupSx } from '../../../theme/formSx';
import { useLocale } from '../../../i18n/useLocale';
import { viewerTimeZone } from '../../../lib/viewerTimeZone';
import { effortTabSx } from './project/effortTabSx';
import { Link as RouterLink } from 'react-router-dom';
import { FxMissingMark, percentText } from './CostLinesSection';
import { COSTS_QUERY_KEY, type CostLine, type RecordCosts } from './costsTypes';
import { parseTargetDays, type AnnualFunding, type EffortType, type FundedEffortPreview } from './fundedEffort';

type Props = {
  projectId: string; line: CostLine; data: RecordCosts; year: number | null; columnLabel: string; category: string | null;
  canOpen: boolean; canLink: boolean; names: Map<string, string>; onClose: () => void;
};

function Amounts({ line, data, year, columnLabel }: Props) {
  const { t } = useTranslation('portfolio', { keyPrefix: 'workspace.costs' });
  const locale = useLocale();
  const amount = (n: number) => formatAmount(n, locale);
  const covered = line.years.some(e => e.counted);
  return (
    <Box sx={{ overflowX: 'auto' }}>
      <table className="kanap-table">
        <thead><tr>
          <th>{data.currency}</th><th className="r">{columnLabel}</th><th className="r">{t('funding.share')}</th>
          {covered && <><th className="r">{t('funding.inTime')}</th><th className="r">{t('funding.extra')}</th>
            <th className="r">{t('funding.finalExtra')}</th></>}
        </tr></thead>
        <tbody>{line.years.filter(e => year == null || year === e.year).map(e => {
          const net = e.counted ?? { estimate: e.amount, at_completion: e.amount };
          return <tr key={e.year}>
            <td>{e.year}{e.fx_missing && <FxMissingMark text={t('lines.fxMissing', { year: e.year })} />}</td>
            <td className="r">{e.line_amount == null ? DASH : amount(e.line_amount)}</td>
            <td className="r">{amount(e.amount)}{e.pct != null && e.line_amount != null &&
              <Box component="span" color="kanap.text.secondary"> · {e.share == null && line.source === 'link'
                ? t('breakdown.implicit') : percentText(e.pct, locale)}</Box>}</td>
            {covered && <><td className="r">{amount(e.amount - net.estimate)}</td>
              <td className="r">{amount(net.estimate)}</td><td className="r">{amount(net.at_completion)}</td></>}
          </tr>;
        })}</tbody>
      </table>
    </Box>
  );
}

function Days({ rows, highlight }: { rows: AnnualFunding[]; highlight?: number | null }) {
  const { t } = useTranslation('portfolio', { keyPrefix: 'workspace.costs.funding' });
  const locale = useLocale();
  const days = (n: number | null) => n == null ? DASH : formatDecimal(n, locale, 2);
  const diff = (n: number, budget: number | null) => {
    const delta = budget == null ? null : Math.round((n - budget) * 100) / 100 || 0;
    return <td className="r"><Box color={delta && delta > 0 ? 'kanap.orangeText' : 'kanap.text.secondary'}>
      {delta && delta > 0 ? '+' : ''}{days(delta)}
    </Box></td>;
  };
  const total = rows.reduce((a, r) => ({
    ...a, funded: r.funded == null || a.funded == null ? null : a.funded + r.funded,
    planned: a.planned + r.planned, actual: a.actual + r.actual,
  }), { year: 0, funded: 0, planned: 0, actual: 0, amount: 0, options: null } as AnnualFunding);
  return <Box sx={{ overflowX: 'auto', '& tr:last-child td': { fontWeight: 600 }, fontVariantNumeric: 'tabular-nums' }}>
    <table className="kanap-table">
      <thead><tr><th>{t('days')}</th>
        {(['budget', 'planned', 'gap', 'actual', 'gap'] as const).map((key, i) =>
          <th className="r" key={i}>{t(key)}</th>)}
      </tr></thead>
      <tbody>{[...rows, total].map(row => <Box component="tr" key={row.year}
        sx={{ bgcolor: row.year === highlight ? 'action.selected' : undefined }}>
        <td>{row.year || t('total')}</td><td className="r">{days(row.funded)}</td>
        <td className="r">{days(row.planned)}</td>{diff(row.planned, row.funded)}
        <td className="r">{days(row.actual)}</td>{diff(row.actual, row.funded)}
      </Box>)}</tbody>
    </table>
  </Box>;
}

export default function FundedEffortDialog(props: Props) {
  const { projectId, line, data, year, canOpen, canLink, category, names, onClose } = props;
  const { t } = useTranslation('portfolio', { keyPrefix: 'workspace.costs.funding' });
  const { t: common } = useTranslation('common');
  const locale = useLocale();
  const client = useQueryClient();
  const ref = refOf('budget', line.item_number);
  const candidates = canOpen && data.view === 'detailed' && line.source === 'link'
    ? (line.covered_user_ids ?? []).filter(id => names.has(id)) : [];
  const [selected, select] = React.useState(candidates[0]);
  const person = candidates.includes(selected) ? selected : undefined;
  const url = '/portfolio/projects/' + projectId + '/costs/lines/' + line.id + '/effort';
  const [preview, setPreview] = React.useState<FundedEffortPreview>();
  const [type, setType] = React.useState<EffortType>();
  const [action, choose] = React.useState<'effort' | 'share' | null>(null);
  const [basis, setBasis] = React.useState<'planned' | 'actual'>('planned');
  const [exercise, setExercise] = React.useState<number | null>(year);
  const [input, setInput] = React.useState<string>();
  const [pending, setPending] = React.useState(!!person);
  const [refresh, setRefresh] = React.useState(0);
  const [failed, setFailed] = React.useState(false);
  const [shareHintOpen, setShareHintOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const locked = React.useRef(false);
  const target = input === undefined ? undefined : parseTargetDays(input);
  const invalid = input !== undefined && target == null;
  const reset = () => {
    setPending(true); setPreview(undefined); setFailed(false); setInput(undefined);
    setType(undefined); choose(null); setRefresh(r => r + 1);
  };

  React.useEffect(() => {
    if (!person || invalid) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await api.post<FundedEffortPreview>(url + '/preview', {
          user_id: person, effort_type: type, target_days: target,
        }, { signal: controller.signal, params: { tz: viewerTimeZone() } });
        if (!controller.signal.aborted) setPreview(data);
      } catch {
        if (!controller.signal.aborted) { setFailed(true); setPreview(undefined); }
      } finally {
        if (!controller.signal.aborted) setPending(false);
      }
    }, input === undefined ? 0 : 300);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [url, type, input, target, invalid, person, refresh]);

  const days = (n: number | null) => n == null ? DASH : formatDecimal(n, locale, 2);
  const money = (n: number) => formatDecimal(n, locale, 2) + ' ' + data.currency;
  const rows = preview?.annual ?? [];
  const options = canLink ? rows.filter(r => r.options) : [];
  const row = options.find(r => r.year === exercise)
    ?? options.find(r => r.options?.[basis] != null && r[basis] !== r.funded)
    ?? options.find(r => r.options?.[basis] != null) ?? options[0];
  const share = preview?.years.find(y => y.year === row?.year)?.share;
  // The totals in the Costs tab are rounded to whole currency units.
  const currentAmount = share && 'amount' in share ? share.amount : row?.amount;
  const amount = row?.options?.[basis];
  const current = preview && !pending && !invalid && !failed && !preview.blockers.includes('stale');
  const allowed = current && (action === 'share' ? amount != null && row[basis] !== row.funded
    : action === 'effort' && preview.can_apply && preview.target_days != null);
  const apply = async () => {
    if (!allowed || !preview || locked.current) return;
    locked.current = true;
    setSaving(true);
    try {
      const params = { tz: viewerTimeZone() };
      const args = { user_id: person, revision: preview.revision };
      if (action === 'share') {
        await api.post(url + '/align-budget', { ...args, year: row.year, basis, amount }, { params });
      } else {
        const { data: result } = await api.post<FundedEffortPreview>(url + '/apply', {
          ...args, effort_type: preview.effort_type, target_days: preview.target_days,
        }, { params });
        if (!result.applied) { setFailed(true); return; }
      }
      await Promise.all([
        COSTS_QUERY_KEY, ['project-effort-allocations', projectId], ['portfolio-project'],
        ['portfolio-projects'], ['portfolio', 'planning', 'roadmap'], ['roadmap-comparison'],
        recordHistoryQueryKey('portfolio_projects', projectId),
      ].map(queryKey => client.invalidateQueries({ queryKey })));
      onClose();
    } catch { setFailed(true); }
    finally { locked.current = false; setSaving(false); }
  };

  const editable = preview && !preview.blockers.includes('read_only');
  const name = person ? names.get(person) : data.view === 'detailed'
    ? line.covered_user_ids?.map(id => names.get(id)).filter(Boolean).join(', ') : null;
  return (
    <KanapDialog open sx={{ maxWidth: 760 }} title={[name, ref, !name && line.product_name].filter(Boolean).join(' · ')}
      subtitle={[name && line.product_name, line.supplier_name, !name && category].filter(Boolean).join(' · ')}
      disableEscapeKeyDown={action === 'share' && !failed && amount != null && shareHintOpen}
      onClose={() => { if (!locked.current) onClose(); }} onSave={apply}
      cancelLabel={action ? undefined : common('buttons.close')} showSave={!!action && !failed}
      saveDisabled={!allowed} saveLoading={saving} saveLabel={action === 'share' ? t('saveShare') : t('saveDays')}>
      <Stack spacing={2} sx={effortTabSx}>
        {candidates.length > 1 && <TextField select size="small" label={t('person')} disabled={saving}
          value={selected} onChange={event => { reset(); select(event.target.value); }}>
          {candidates.map(id => <MenuItem key={id} value={id}>{names.get(id)}</MenuItem>)}
        </TextField>}
        {failed && <Box role="alert">
          <Typography color="error" variant="body2">{t('failed')}</Typography>
          <Button variant="action" onClick={reset}>{t('refresh')}</Button>
        </Box>}
        {!preview && pending && <Typography role="status">{t('loading')}</Typography>}
        {person && preview && <>
          <Days rows={rows} highlight={action === 'share' ? row?.year : year} />
          {preview.warnings.includes('partial') && <Typography variant="body2">
            {t('partial')} {preview.warnings.filter(w => ['multiple_lines', 'shared', 'outside_period'].includes(w)).map(w => t(w)).join(' ')}
            {preview.years.filter(y => y.reason && y.reason !== 'shared').map(y => ' ' + y.year + ' · ' + t(y.reason!))}
          </Typography>}
          {!failed && (editable || options.length > 0) && (
            <ToggleButtonGroup size="small" exclusive disabled={saving} value={action}
              sx={{ ...compactToggleGroupSx, alignSelf: 'flex-start' }}
              onChange={(_, value) => {
                if (input !== undefined || type) { setInput(undefined); setType(undefined); setPending(true); }
                choose(value);
                if (value === 'share') setExercise(row.year);
              }}>
              {editable && <ToggleButton value="effort">{t('changeDays')}</ToggleButton>}
              {options.length > 0 && <ToggleButton value="share">{t('changeShare')}</ToggleButton>}
            </ToggleButtonGroup>
          )}
          {action === 'effort' && !failed && editable && <Stack spacing={1.5}>
            {preview.effort_types.length > 1 && <TextField select size="small" label={t('effort')} disabled={saving}
              value={preview.effort_type} onChange={event => {
                if (event.target.value === preview.effort_type) return;
                setPending(true); setInput(undefined); setType(event.target.value as EffortType);
              }}>
              {preview.effort_types.map(k => <MenuItem key={k} value={k}>{t(k)}</MenuItem>)}
            </TextField>}
            {(preview.warnings.includes('partial') || input !== undefined) &&
              <TextField size="small" label={t('target', { name })} value={input ?? ''} disabled={saving}
                error={invalid} helperText={invalid ? t('invalid') : undefined}
                onChange={e => { setInput(e.target.value); setPending(true); }} />}
            {current && preview.after_days != null && <>
              <Typography variant="body2">{t('impact', { name, before: days(preview.planned_days), after: days(preview.target_days),
                team: t(preview.effort_type), total: days(preview.before_days), next: days(preview.after_days) })}</Typography>
              <Typography variant="caption" color="kanap.text.secondary">{t('unchanged')}
                {preview.warnings.includes('manual') && ' ' + t('manual')}</Typography>
            </>}
            {current && preview.blockers.filter(k => k !== 'target_required').map(k =>
              <Typography key={k} variant="body2" role="status">{t(k)}</Typography>)}
          </Stack>}
          {action === 'share' && !failed && row?.options && <Stack spacing={1.5}>
            <Stack direction="row" flexWrap="wrap" alignItems="flex-end" gap={1.5}>
              <TextField select size="small" sx={{ minWidth: 128 }} label={t('year')} value={row.year} disabled={saving}
                onChange={event => setExercise(Number(event.target.value))}>
                {options.map(o => <MenuItem key={o.year} value={o.year}>{o.year}</MenuItem>)}
              </TextField>
              <ToggleButtonGroup exclusive size="small" sx={compactToggleGroupSx} value={basis} disabled={saving} onChange={(_, value) => value && setBasis(value)}>
                {(['planned', 'actual'] as const).map(key =>
                  <ToggleButton key={key} value={key}>{t(key)} · {days(row[key])} {t('unit')}</ToggleButton>)}
              </ToggleButtonGroup>
            </Stack>
            <Stack direction="row" alignItems="center" gap={0.75}>
              <Typography variant="body2" role="status">{amount == null ? t('limit', { amount: money(row.options.available) })
                : row[basis] === row.funded ? t('no_change')
                : t('shareImpact', { ref, year: row.year, from: money(currentAmount), to: money(amount) })}</Typography>
              {amount != null && <InfoHint text={t('onlyShare')} placement="top" onOpenChange={setShareHintOpen} />}
            </Stack>
          </Stack>}
        </>}
        {person && preview ? <Box component="details" sx={{ '& summary': { cursor: 'pointer', fontSize: 13, color: 'kanap.text.secondary' } }}>
          <summary>{t('amounts', { currency: data.currency })}</summary>
          <Amounts {...props} year={null} />
        </Box> : !person || failed ? <Amounts {...props} /> : null}
        {canOpen && <RouterLink className="kanap-link-teal" to={pathOf('budget', line)}>{t('open', { ref: ref ?? line.product_name })}</RouterLink>}
      </Stack>
    </KanapDialog>
  );
}
