import React from 'react';
import { Box, Button, IconButton, Link, Tooltip } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import ReplayIcon from '@mui/icons-material/Replay';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { KanapDialog, useKanapDialogs } from '../../../components/design';
import { recordHistoryQueryKey } from '../../../components/history/recordHistoryTabKey';
import InfoHint from '../../../components/workspace/InfoHint';
import { refOf } from '../../../components/workspace/relations/helpers';
import { formatAmount, formatNumber } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import { formatShortInstantDate } from '../../../lib/dateFormat';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { getDotColor } from '../../../utils/statusColors';
import { formatFigure } from '../figures';
import { effortTabSx } from './project/effortTabSx';
import { COSTS_QUERY_KEY, personName, type CostCause, type Figures, type ProjectBudget, type RecordCosts } from './costsTypes';

const bandSx: SxProps<Theme> = (theme) => ({
  '&&': { containerType: 'inline-size', gap: '12px 20px', p: '12px 16px' },
  '& .kanap-ov-group': {
    maxWidth: '100%',
    '@container (max-width: 640px)': { flexBasis: 'calc(50% - 10px)' },
    '@container (max-width: 380px)': { flexBasis: '100%' },
  },
  '& .kanap-ov-main': { flexWrap: 'wrap', gap: '4px' },
  '& .kanap-ov-val': {
    fontSize: 16, fontVariantNumeric: 'tabular-nums',
    '@container (max-width: 460px)': { fontSize: 14 },
  },
  // Over the effort tab's primary colour of a figure (`.kanap-ov-val`): above budget, below budget.
  '& .kanap-ov-val.kanap-variance-over': { color: theme.palette.kanap.danger },
  '& .kanap-ov-val.kanap-variance-under': { color: getDotColor('success', theme.palette.mode) },
});

// A signed whole amount, grouped as `formatAmount` groups it.
const SIGNED_OPTIONS = { maximumFractionDigits: 0, signDisplay: 'exceptZero', useGrouping: 'always' } as unknown as Intl.NumberFormatOptions;

const sumOf = (rows: Figures[], key: 'estimate' | 'actual' | 'at_completion') => rows.reduce((sum, row) => sum + row[key], 0);

/**
 * The band of a project's Costs tab: the budget (the latest photo of the costs; before one, today's
 * estimate "(not frozen)", why in a tooltip, with the gesture that freezes it), the actual, the cost
 * at completion, then the variance with a link to the window of its causes. The date, author and kind of the photo are in a tooltip; an
 * administrator of the costs freezes it again after a short confirmation. A warning beside the
 * budget says what it could not count (a missing exchange rate, days without a daily cost). Once the reporting
 * currency changed, the budget keeps its own and the variance gives way to a warning.
 */
/** Why a budget is not frozen, by the project's status (the record's, already loaded by the page). */
function notFrozenWhy(status: string | undefined, canFreeze: boolean): string {
  if (status === 'in_progress' || status === 'in_testing' || status === 'on_hold') return canFreeze ? 'startedCanFreeze' : 'started';
  if (status === 'done' || status === 'cancelled') return 'ended';
  return 'notStarted';
}

export default function CostBudgetBand({ id, status, data, budget, typeName, onError }: {
  id: string;
  /** The project's status, from its record. */
  status?: string;
  data: RecordCosts;
  budget: ProjectBudget;
  typeName: (typeId: string | null) => string;
  onError: (message: string | null) => void;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const locale = useLocale();
  const queryClient = useQueryClient();
  const dialogs = useKanapDialogs();
  const [busy, setBusy] = React.useState(false);
  const [causesView, setCausesView] = React.useState<'closed' | 'summary' | 'details'>('closed');
  const amount = (value: number) => formatAmount(value, locale);
  const signed = (value: number) => formatNumber(Math.round(value), locale, SIGNED_OPTIONS);

  const write = async (path: string) => {
    onError(null);
    setBusy(true);
    try {
      await api.post(`/portfolio/projects/${id}/costs/${path}`);
    } catch (error) {
      onError(getApiErrorMessage(error, t, t('portfolio:workspace.costs.writeFailed')));
    } finally {
      setBusy(false);
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: COSTS_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: recordHistoryQueryKey('portfolio_projects', id) }),
    ]);
  };
  const redo = async () => {
    const ok = await dialogs.confirm({
      title: t('portfolio:workspace.costs.budget.redoTitle'),
      message: t('portfolio:workspace.costs.budget.redoBody'),
      confirmLabel: t('portfolio:workspace.costs.budget.redoConfirm'),
    });
    if (ok) await write('baseline/redo');
  };

  const causeName = (cause: CostCause): string => {
    const name = (() => {
      switch (cause.kind) {
        case 'time':
          // A contract type deleted since keeps the photo's name.
          return data.employment_types.some((type) => type.id === cause.employment_type_id) || !cause.employment_type_name
            ? typeName(cause.employment_type_id)
            : cause.employment_type_name;
        case 'person':
          return cause.gone
            ? t('portfolio:workspace.costs.budget.deletedPerson')
            : personName({ first_name: cause.first_name ?? '', last_name: cause.last_name ?? '' });
        case 'line': {
          const ref = refOf('budget', cause.item_number);
          return ref ? `${ref} ${cause.product_name}` : cause.product_name;
        }
        case 'hidden_lines':
          return t('portfolio:workspace.costs.rows.hiddenLines', { count: cause.count });
        default:
          return cause.label;
      }
    })();
    if (cause.change === 'appeared') return t('portfolio:workspace.costs.budget.causeAppeared', { name });
    if (cause.change === 'disappeared') return t('portfolio:workspace.costs.budget.causeDisappeared', { name });
    return name;
  };

  const figure = (label: string, value: React.ReactNode, extra?: React.ReactNode, below?: React.ReactNode) => (
    <Box className="kanap-ov-group">
      <Box component="span" className="kanap-ov-label">{label}</Box>
      <Box className="kanap-ov-main">
        {value}
        {extra}
      </Box>
      {below}
    </Box>
  );

  /** A warning alone, its tooltip as its accessible name: the incomplete budget, the currency changed. */
  const warning = (text: string) => (
    <Tooltip title={text} placement="top">
      <WarningAmberOutlinedIcon tabIndex={0} role="img" aria-hidden={false} aria-label={text} className="kanap-cost-missing" />
    </Tooltip>
  );

  const budgetFigure = budget.state === 'frozen'
    ? figure(
      t('portfolio:workspace.costs.breakdown.baseline'),
      <Box component="span" className="kanap-ov-val">{`${amount(budget.baseline.total)} ${budget.baseline.currency}`}</Box>,
      <>
        <InfoHint
          text={t(budget.baseline.taken_by ? 'portfolio:workspace.costs.budget.photo' : 'portfolio:workspace.costs.budget.photoNoName', {
            kind: t(`portfolio:workspace.costs.budget.kinds.${budget.baseline.kind}`),
            date: formatShortInstantDate(budget.baseline.taken_at, locale, { year: 'always' }),
            name: budget.baseline.taken_by,
          })}
        />
        {budget.incomplete && warning([
          budget.incomplete.fx_missing ? t('portfolio:workspace.costs.budget.incompleteFx') : null,
          budget.incomplete.unrated_days > 0
            ? t('portfolio:workspace.costs.budget.incompleteDays', { days: formatFigure(budget.incomplete.unrated_days, locale, 1) })
            : null,
          budget.can_redo ? t('portfolio:workspace.costs.budget.redoHint') : null,
        ].filter(Boolean).join(' '))}
        {budget.can_redo && (
          <Tooltip title={t('portfolio:workspace.costs.budget.redo')}>
            <IconButton size="small" aria-label={t('portfolio:workspace.costs.budget.redo')} disabled={busy} onClick={redo} sx={{ p: '2px', color: 'kanap.text.tertiary' }}>
              <ReplayIcon sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
        )}
      </>,
    )
    : figure(
      t('portfolio:workspace.costs.breakdown.baseline'),
      <Box component="span" className="kanap-ov-val">{`${amount(sumOf(data.totals, 'estimate'))} ${data.currency}`}</Box>,
      <>
        <Box component="span" sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>{t('portfolio:workspace.costs.budget.notFrozenMark')}</Box>
        <InfoHint text={t(`portfolio:workspace.costs.budget.notFrozenWhy.${notFrozenWhy(status, budget.can_freeze)}`)} />
        {budget.can_freeze && (
          <Button variant="action" disabled={busy} onClick={() => write('baseline')}>{t('portfolio:workspace.costs.budget.freeze')}</Button>
        )}
      </>,
    );

  const variance = budget.state === 'frozen' ? budget.variance : null;
  const main: CostCause[] = [];
  const other: CostCause[] = [];
  for (const cause of variance?.causes ?? []) {
    // Strictly below 0.1% of this item's frozen budget. New and zero-budget items stay visible.
    if (cause.change === 'changed' && Math.abs(cause.amount) * 1000 < Math.abs(cause.budget)) other.push(cause);
    else main.push(cause);
  }
  const rowCount = main.length + (other.length ? 1 : 0);
  const expanded = causesView === 'details';
  const causeRow = (cause: CostCause, index: number) => (
    <tr key={index}>
      <td>{causeName(cause)}</td>
      <td className="r">{amount(cause.budget)}</td>
      <td className="r">{amount(cause.at_completion)}</td>
      <td className="r">{signed(cause.amount)}</td>
    </tr>
  );
  const tone = (value: number) => (value > 0 ? 'kanap-variance-over' : value < 0 ? 'kanap-variance-under' : undefined);
  const varianceText = (value: NonNullable<typeof variance>) => [
    `${signed(value.amount)} ${data.currency}`,
    value.pct == null ? null : `(${formatNumber(value.pct / 100, locale, { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' })})`,
  ].filter(Boolean).join(' ');

  return (
    <Box className="kanap-effort-overview" sx={bandSx}>
      {budgetFigure}
      {figure(t('portfolio:workspace.costs.breakdown.logged'), <Box component="span" className="kanap-ov-val">{`${amount(sumOf(data.totals, 'actual'))} ${data.currency}`}</Box>)}
      {figure(t('portfolio:workspace.costs.breakdown.forecast'), <Box component="span" className="kanap-ov-val">{`${amount(sumOf(data.totals, 'at_completion'))} ${data.currency}`}</Box>)}
      {budget.state === 'frozen' && budget.currency_changed && figure(
        t('portfolio:workspace.costs.breakdown.variance'),
        warning(t('portfolio:workspace.costs.budget.currencyChanged')),
      )}
      {variance && figure(
        t('portfolio:workspace.costs.breakdown.variance'),
        rowCount > 0 ? (
          <Link component="button" type="button" underline="hover" color="inherit"
            aria-label={t('portfolio:workspace.costs.budget.causes', { total: rowCount })}
            sx={{ display: 'inline-flex', alignItems: 'center' }} onClick={() => setCausesView('summary')}>
            <Box component="span" className={['kanap-ov-val', tone(variance.amount)].filter(Boolean).join(' ')}>{varianceText(variance)}</Box>
            <KeyboardArrowRightIcon sx={{ fontSize: 16 }} />
          </Link>
        ) : <Box component="span" className="kanap-ov-val">{varianceText(variance)}</Box>,
      )}
      {variance && (
        <KanapDialog
          open={causesView !== 'closed'}
          title={t('portfolio:workspace.costs.budget.causesTitle')}
          onClose={() => setCausesView('closed')}
          onSave={() => undefined}
          showSave={false}
          cancelLabel={t('common:buttons.close')}
        >
          <Box sx={effortTabSx}>
            <table className="kanap-table">
              <thead>
                <tr>
                  <th>{t('portfolio:workspace.costs.budget.cause')}</th>
                  <th className="r">{t('portfolio:workspace.costs.budget.label')}</th>
                  <th className="r">{t('portfolio:workspace.costs.breakdown.forecast')}</th>
                  <th className="r">{t('portfolio:workspace.costs.budget.variance')}</th>
                </tr>
              </thead>
              <tbody>
                {main.map(causeRow)}
                {other.length > 0 && (
                  <tr>
                    <td colSpan={expanded ? 4 : 1}>
                      <Link
                        component="button"
                        type="button"
                        color="inherit"
                        underline="hover"
                        aria-expanded={expanded}
                        onClick={() => setCausesView(expanded ? 'summary' : 'details')}
                        sx={{ display: 'inline-flex', alignItems: 'center', font: 'inherit' }}
                      >
                        <KeyboardArrowRightIcon sx={{ fontSize: 18, transform: expanded ? 'rotate(90deg)' : undefined }} />
                        {t('portfolio:workspace.costs.budget.otherVariances', { total: other.length })}
                      </Link>
                    </td>
                    {!expanded && (
                      <>
                        <td className="r">{amount(other.reduce((sum, cause) => sum + cause.budget, 0))}</td>
                        <td className="r">{amount(other.reduce((sum, cause) => sum + cause.at_completion, 0))}</td>
                        <td className="r">{signed(other.reduce((sum, cause) => sum + cause.amount, 0))}</td>
                      </>
                    )}
                  </tr>
                )}
              </tbody>
              {expanded && <Box component="tbody" sx={{ '& td:first-of-type': { pl: '26px' } }}>{other.map(causeRow)}</Box>}
            </table>
          </Box>
        </KanapDialog>
      )}
    </Box>
  );
}
