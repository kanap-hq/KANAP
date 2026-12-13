import React from 'react';
import { Box, Button, IconButton, Menu, MenuItem, Stack, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CloseIcon from '@mui/icons-material/Close';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import { Link as RouterLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../auth/AuthContext';
import { KanapDialog } from '../../../components/design';
import InfoHint from '../../../components/workspace/InfoHint';
import { RelationRef } from '../../../components/workspace/RelationsTable';
import { DASH, pathOf, refOf } from '../../../components/workspace/relations/helpers';
import { formatAmount, formatDecimal } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import { formatFigure } from '../figures';
import { effortTabSx } from './project/effortTabSx';
import { FxMissingMark, percentText, useCostLinesActions } from './CostLinesSection';
import { useCostItemsActions } from './CostItemsSection';
import FundedEffortDialog from './FundedEffortDialog';
import CostBudgetBand from './CostBudgetBand';
import { personName, type CostLine, type CostPerson, type Days, type RecordCosts } from './costsTypes';
import { projectCostRows, sumCosts } from './projectCostRows';

type Props = {
  id: string;
  status?: string;
  data: RecordCosts;
  columnLabel: string;
  typeName: (id: string | null) => string;
  natureName: (id: string | null) => string;
  canWrite: boolean;
  canLink: boolean;
  canOpenLines: boolean;
};

const toggleSx = {
  display: 'inline-flex', alignItems: 'center', textAlign: 'left', verticalAlign: 'middle',
  border: 0, background: 'none', p: 0, gap: '5px', color: 'inherit', font: 'inherit', cursor: 'pointer',
  '&:hover': { textDecoration: 'underline' },
} as const;

function Disclosure({ open, onClick, children }: { open: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Box component="button" type="button" aria-expanded={open} onClick={onClick} sx={toggleSx}>
      <ChevronRightIcon sx={{ color: 'kanap.text.tertiary', fontSize: 16, transform: open ? 'rotate(90deg)' : undefined }} />
      {children}
    </Box>
  );
}

function Warning({ hint }: { hint: string }) {
  return (
    <Tooltip title={hint} placement="top">
      <WarningAmberOutlinedIcon tabIndex={0} role="img" aria-hidden={false} aria-label={hint} className="kanap-cost-missing" />
    </Tooltip>
  );
}

function sumDays(rows: Days[]) {
  return rows.reduce((acc, r) => ({
    estimate_days: acc.estimate_days + r.estimate_days,
    actual_days: acc.actual_days + r.actual_days,
    at_completion_days: acc.at_completion_days + r.at_completion_days,
  }), { estimate_days: 0, actual_days: 0, at_completion_days: 0 });
}

const hasDays = (row: Omit<Days, 'year'>) => row.estimate_days > 0 || row.actual_days > 0 || row.at_completion_days > 0;

export default function ProjectCosts({ id, data, status, columnLabel, typeName, natureName, canLink, canWrite, canOpenLines }: Props) {
  const { t } = useTranslation(['portfolio', 'common']);
  const locale = useLocale();
  const { hasLevel } = useAuth();
  const canOpenContributor = hasLevel('portfolio_settings', 'reader');
  const [selected, setSelected] = React.useState<number | null>(null);
  const [add, setAdd] = React.useState<HTMLElement | null>(null);
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [writeError, onError] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set(['team', 'expenses']));
  const toggle = (key: string) => setExpanded(current => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });
  const base = { kind: 'projects' as const, id, data, onError };
  const lines = useCostLinesActions({ ...base, columnLabel, typeName });
  const items = useCostItemsActions(base);
  const detail = data.lines.find(line => line.id === detailId);
  const year = selected !== null && data.years.includes(selected) ? selected : null;
  const period = <T extends { year: number }>(rows: T[]) => year === null ? rows : rows.filter(row => row.year === year);
  const amount = (n: number) => formatAmount(n, locale);
  const days = (n: number) => t('portfolio:workspace.project.effort.values.mdValue', { value: formatFigure(n, locale, 2) });
  const { team, expenses } = projectCostRows(data, year);
  const total = sumCosts(period(data.totals));
  const unvalued = sumDays(period(data.unvalued));
  const unvaluedNames = team.flatMap(row => {
    if (row.kind !== 'person') return [];
    const p = row.person;
    return period(p.years).some(entry => {
      const rate = entry.day_rate === undefined ? p.daily_rate : entry.day_rate;
      return p.covered_by_hidden && rate == null ? entry.actual_days > 0 && !entry.actual : !rate && hasDays(entry);
    }) ? [personName(p)] : [];
  });
  if (data.unassigned && hasDays(sumDays(period(data.unassigned)))) unvaluedNames.push(t('portfolio:workspace.costs.rows.unassigned'));
  const empty = !team.length && !expenses.length && !hasDays(unvalued);
  const cells = (value: typeof total, time = true) => (
    <>
      <td className="r">{amount(value.estimate)}</td>
      <td className="r">{time ? amount(value.actual) : DASH}</td>
      <td className="r">{amount(value.at_completion)}</td>
    </>
  );
  const group = (key: 'team' | 'expenses', title: string) => (
    <tr className="kanap-cost-group">
      <td colSpan={2}><Disclosure open={expanded.has(key)} onClick={() => toggle(key)}>{title}</Disclosure></td>
      {cells(sumCosts((key === 'team' ? team : expenses).map(row => row.amounts)), key === 'team')}
      {canWrite && <td />}
    </tr>
  );
  const lineButton = (line: CostLine) => (
    <Box key={line.id} component="button" type="button" sx={toggleSx} onClick={() => setDetailId(line.id)}>
      <RelationRef>{refOf('budget', line.item_number) ?? line.product_name}</RelationRef>
      <ChevronRightIcon sx={{ fontSize: 14 }} />
    </Box>
  );
  const lineActions = (line: CostLine) => line.source === 'link' && (
    <>
      <IconButton size="small" aria-label={t('portfolio:workspace.costs.lines.edit', { name: line.product_name })} onClick={() => lines.setEditing(line)}>
        <EditOutlinedIcon sx={{ fontSize: 16 }} />
      </IconButton>
      {canLink && (
        <IconButton size="small" aria-label={t('portfolio:workspace.costs.lines.unlink', { name: line.product_name })} onClick={() => lines.unlink(line)}>
          <CloseIcon sx={{ fontSize: 16 }} />
        </IconButton>
      )}
    </>
  );
  const fx = (y: number) => <FxMissingMark text={t('portfolio:workspace.costs.lines.fxMissing', { year: y })} />;
  const people = new Map(data.team?.map(p => [p.user_id, personName(p)]));
  const sourcesById = new Map<string, CostLine[]>();
  for (const line of data.lines) {
    for (const uid of line.covered_user_ids ?? []) {
      const group = sourcesById.get(uid) ?? [];
      group.push(line);
      sourcesById.set(uid, group);
    }
  }
  const visibleSource = (p: CostPerson, typeId: string | null) => {
    const sources = sourcesById.get(p.user_id) ?? [];
    if (sources.length) return <Stack alignItems="start">{sources.map(lineButton)}</Stack>;
    return p.covered_by_hidden ? t('portfolio:workspace.costs.rows.coveredByHidden') : typeName(typeId);
  };
  const rateFor = (p: CostPerson, entry: CostPerson['years'][number]) => {
    const rate = entry.day_rate === undefined ? p.daily_rate : entry.day_rate;
    if (rate == null) return null;
    return rate === 0 ? t('portfolio:workspace.costs.rate.zero')
      : t('portfolio:workspace.costs.rate.perDay', { amount: formatDecimal(rate, locale, 2), currency: data.currency });
  };
  return (
    <Stack spacing={2} sx={{
      '& tr.kanap-cost-group td': { bgcolor: 'kanap.bg.drawer' },
      '& tr.kanap-cost-sub td': { color: 'kanap.text.secondary', fontSize: 12 },
      '& tr.kanap-cost-sub td:first-of-type': { pl: '48px' },
      '& .kanap-table td.r': { whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
      '& .kanap-table td:nth-of-type(2)': { color: 'kanap.text.secondary', fontSize: 12 },
      '& .kanap-table td.r:nth-of-type(2)': { color: 'kanap.text.primary', fontSize: 13 },
      '& .kanap-table .cost-actions': { whiteSpace: 'nowrap', width: '1%', textAlign: 'right' },
    }}>
      {data.budget && <CostBudgetBand id={id} status={status} data={data} budget={data.budget} typeName={typeName} onError={onError} />}
      <Stack direction="row" useFlexGap flexWrap="wrap" alignItems="center" justifyContent="space-between" gap={1}>
        <ToggleButtonGroup size="small" exclusive value={year ?? 'all'} onChange={(_, value) => {
          if (value !== null) setSelected(value === 'all' ? null : value);
        }} sx={{ flexWrap: 'wrap' }}>
          <ToggleButton value="all">{t('portfolio:workspace.costs.breakdown.whole')}</ToggleButton>
          {data.years.map(y => <ToggleButton value={y} key={y}>{y}</ToggleButton>)}
        </ToggleButtonGroup>
        {canWrite && (
          <>
            <Button size="small" variant="contained" startIcon={<AddIcon />} aria-haspopup="menu" aria-expanded={!!add}
              onClick={e => setAdd(e.currentTarget)}>{t('common:buttons.add')}</Button>
            <Menu anchorEl={add} open={!!add} onClose={() => setAdd(null)}>
              {canLink && <MenuItem onClick={() => { lines.setPicker(add); setAdd(null); }}>{t('portfolio:workspace.costs.lines.link')}</MenuItem>}
              <MenuItem onClick={() => { items.setEditing('new'); setAdd(null); }}>{t('portfolio:workspace.costs.items.add')}</MenuItem>
            </Menu>
          </>
        )}
      </Stack>
      {writeError && <Typography role="alert" color="error">{writeError}</Typography>}
      {empty ? <Typography variant="body2" color="text.secondary">{t('portfolio:workspace.costs.empty')}</Typography> : (
        <Box sx={{ overflowX: 'auto' }}>
          <table className="kanap-table">
            <thead><tr>
              <th>{t('portfolio:workspace.costs.breakdown.entry')}</th>
              <th>{t('portfolio:workspace.costs.breakdown.source')}</th>
              <th className="r">{t('portfolio:workspace.costs.figures.estimate')}</th>
              <th className="r">{t('portfolio:workspace.costs.figures.actual')}</th>
              <th className="r">{t('portfolio:workspace.costs.breakdown.forecast')}</th>
              {canWrite && <th aria-hidden />}
            </tr></thead>
            <tbody>
              {(team.length > 0 || hasDays(unvalued)) && group('team', t('portfolio:workspace.costs.breakdown.team'))}
              {expanded.has('team') && team.map(row => {
                if (row.kind === 'block') return (
                  <tr key={row.block.employment_type_id ?? 'none'} className="kanap-cost-block">
                    <td colSpan={2}>{typeName(row.block.employment_type_id)}</td>{cells(row.amounts)}{canWrite && <td />}
                  </tr>
                );
                const { person: p, typeId, contracts } = row;
                const years = period(p.years).filter(hasDays);
                const open = expanded.has(p.user_id);
                const name = personName(p);
                const missing = years.some(entry => (entry.day_rate === undefined ? p.daily_rate : entry.day_rate) == null && !entry.fx_missing);
                const hint = !p.contributor_id ? t('portfolio:workspace.costs.rate.notContributorHint')
                  : typeId ? t('portfolio:workspace.costs.rate.typeWithoutCostHint', { type: typeName(typeId) })
                    : t('portfolio:workspace.costs.rate.noTypeHint');
                return (
                  <React.Fragment key={p.user_id}>
                    <tr className="kanap-cost-block">
                      <td>
                        <Disclosure open={open} onClick={() => toggle(p.user_id)}>{name}</Disclosure>
                        {missing && !p.covered_by_hidden && <Warning hint={hint} />}
                        {years.map(e => e.fx_missing && <React.Fragment key={e.year}>{fx(e.year)}</React.Fragment>)}
                        {p.rate_row_missing_years?.filter(y => year === null || y === year).map(y =>
                          <Warning key={y} hint={t('portfolio:workspace.costs.rate.rowMissingHint', { year: y })} />)}
                      </td>
                      <td>{visibleSource(p, typeId)}</td>{cells(row.amounts)}
                      {canWrite && <td className="cost-actions">{contracts.length === 1 && lineActions(contracts[0].line)}</td>}
                    </tr>
                    {open && years.map(e => (
                      <tr className="kanap-cost-sub" key={e.year}>
                        <td>
                          {year === null && data.years.length > 1 && e.year + ' · '}
                          {t('portfolio:workspace.costs.breakdown.included')}
                          {t('portfolio:workspace.costs.personDays', { estimate: days(e.estimate_days), actual: days(e.actual_days) })}
                        </td>
                        <td>{rateFor(p, e)}</td>{cells(e)}{canWrite && <td />}
                      </tr>
                    ))}
                    {open && contracts.map(c => (
                      <tr className="kanap-cost-sub" key={c.line.id}>
                        <td>{t('portfolio:workspace.costs.breakdown.net')}{contracts.length > 1 && ' · ' + c.line.product_name}</td>
                        <td><Box component="button" type="button" sx={toggleSx} onClick={() => setDetailId(c.line.id)}>{t('portfolio:workspace.costs.breakdown.calculation')}</Box></td>
                        {cells(c.amounts, false)}
                        {canWrite && <td className="cost-actions">{contracts.length > 1 && lineActions(c.line)}</td>}
                      </tr>
                    ))}
                    {open && p.contributor_id && canOpenContributor && (
                      <tr className="kanap-cost-sub"><td colSpan={canWrite ? 6 : 5}>
                        <RouterLink className="kanap-cost-link" to={'/portfolio/contributors/' + p.contributor_id}>{name}</RouterLink>
                      </td></tr>
                    )}
                  </React.Fragment>
                );
              })}
              {hasDays(unvalued) && (
                <tr className="kanap-cost-block">
                  <td colSpan={2}>{t('portfolio:workspace.costs.rows.unvalued')}{' '}
                    <InfoHint text={data.view === 'detailed' && unvaluedNames.length
                      ? t('portfolio:workspace.costs.rows.unvaluedWho', { names: unvaluedNames.join(', ') })
                      : t('portfolio:workspace.costs.rows.unvaluedHint')} placement="right" />
                  </td>
                  {[unvalued.estimate_days, unvalued.actual_days, unvalued.at_completion_days].map((n, i) => <td className="r" key={i}>{days(n)}</td>)}
                  {canWrite && <td />}
                </tr>
              )}
              {expenses.length > 0 && group('expenses', t('portfolio:workspace.costs.breakdown.expenses'))}
              {expanded.has('expenses') && expenses.map(row => {
                if (row.kind === 'hidden') return (
                  <tr key="hidden" className="kanap-cost-block">
                    <td colSpan={2}>{t('portfolio:workspace.costs.rows.hiddenLines', { count: row.count })}
                      {data.hidden_lines?.fx_missing && <FxMissingMark text={t('portfolio:workspace.costs.lines.fxMissingHidden')} />}
                    </td>
                    {cells(row.amounts, false)}{canWrite && <td />}
                  </tr>
                );
                if (row.kind === 'item') {
                  const { item } = row;
                  return (
                    <tr key={item.id} className="kanap-cost-block">
                      <td>{item.label}</td><td>{data.nature_dimension ? natureName(item.category_id) : t('portfolio:workspace.costs.breakdown.direct')}</td>
                      {cells(row.amounts, false)}
                      {canWrite && <td className="cost-actions">
                        <IconButton size="small" aria-label={t('portfolio:workspace.costs.items.edit', { name: item.label })} onClick={() => items.setEditing(item)}><EditOutlinedIcon sx={{ fontSize: 16 }} /></IconButton>
                        <IconButton size="small" aria-label={t('portfolio:workspace.costs.items.delete', { name: item.label })} onClick={() => items.remove(item)}><DeleteOutlineIcon sx={{ fontSize: 16 }} /></IconButton>
                      </td>}
                    </tr>
                  );
                }
                const { line } = row;
                return (
                  <tr key={line.id} className="kanap-cost-block">
                    <td>
                      {canOpenLines ? <RouterLink to={pathOf('budget', line)} className="kanap-cost-link">{line.product_name}</RouterLink> : line.product_name}
                      {line.source === 'budget_file' && <InfoHint text={t('portfolio:workspace.costs.lines.fromBudgetFile')} placement="right" />}
                      {period(line.years).map(e => e.fx_missing && <React.Fragment key={e.year}>{fx(e.year)}</React.Fragment>)}
                    </td>
                    <td>{lineButton(line)}</td>{cells(row.amounts, false)}
                    {canWrite && <td className="cost-actions">{lineActions(line)}</td>}
                  </tr>
                );
              })}
              <tr className="kanap-cost-total">
                <td colSpan={2}>{t('portfolio:workspace.costs.rows.total', { currency: data.currency })}</td>
                {cells(total)}{canWrite && <td />}
              </tr>
            </tbody>
          </table>
        </Box>
      )}
      {detail && (
        <ContractDetail key={detail.id} projectId={id} line={detail} data={data} columnLabel={columnLabel} year={year} names={people}
          canOpen={canOpenLines} category={data.nature_dimension ? natureName(detail.category_id) : null} onClose={() => setDetailId(null)} />
      )}
      {lines.dialogs}
      {items.dialogs}
    </Stack>
  );
}

function ContractDetail({ projectId, line, data, year, columnLabel, category, canOpen, names, onClose }: {
  projectId: string; line: CostLine; data: RecordCosts; year: number | null; columnLabel: string; category: string | null;
  canOpen: boolean; names: Map<string, string>; onClose: () => void;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const locale = useLocale();
  const amount = (n: number) => formatAmount(n, locale);
  const ref = refOf('budget', line.item_number);
  const covered = (line.covered_user_ids ?? []).map(id => names.get(id)).filter(Boolean);
  const people = data.blocks.flatMap(b => b.people ?? []).filter(p => line.covered_user_ids?.includes(p.user_id));
  const person = people.length === 1 && line.covered_user_ids?.length === 1 ? people[0] : null;
  const unique = person && data.lines.filter(l => l.covered_user_ids?.includes(person.user_id)).length === 1 && !data.hidden_lines;
  const rows = line.years.filter(e => year === null || year === e.year);
  const [selected, select] = React.useState<string | null>(null);
  const candidates = canOpen && data.view === 'detailed' && line.source === 'link'
    ? (line.covered_user_ids ?? []).filter(id => names.has(id)) : [];
  if (selected && candidates.includes(selected)) {
    return <FundedEffortDialog projectId={projectId} line={line} currency={data.currency}
      person={{ id: selected, name: names.get(selected)! }} onClose={() => select(null)} onApplied={onClose} />;
  }
  return (
    <KanapDialog open title={[ref, line.product_name].filter(Boolean).join(' · ')}
      subtitle={[line.supplier_name, category].filter(Boolean).join(' · ')}
      onClose={onClose} onSave={() => undefined} showSave={false} cancelLabel={t('common:buttons.close')}>
      <Stack spacing={2} sx={effortTabSx}>
        {covered.length > 0 && <Typography variant="body2">{t('portfolio:workspace.costs.lines.covers', { names: covered.join(', ') })}</Typography>}
        {rows.map(entry => {
          const net = entry.counted ?? { estimate: entry.amount, at_completion: entry.amount };
          const time = person?.years.find(e => e.year === entry.year);
          const deduction = (key: 'estimate' | 'at_completion') => {
            const value = entry.amount - net[key];
            const other = unique && time ? value - time[key] : 0;
            return (
              <td className="r">
                {amount(-value)}
                {other > 0 && <Box sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>
                  {t('portfolio:workspace.costs.breakdown.otherYears', { amount: amount(other) + ' ' + data.currency })}
                </Box>}
              </td>
            );
          };
          return (
            <table className="kanap-table" key={entry.year}>
              <thead><tr>
                <th>{t('portfolio:workspace.costs.lines.columns.line', { column: columnLabel, year: entry.year })}</th>
                <th className="r">{t('portfolio:workspace.costs.figures.estimate')}</th>
                <th className="r">{t('portfolio:workspace.costs.breakdown.forecast')}</th>
              </tr></thead>
              <tbody>
                <tr>
                  <td>{entry.line_amount == null ? DASH : amount(entry.line_amount) + ' ' + data.currency}
                    {entry.fx_missing && <FxMissingMark text={t('portfolio:workspace.costs.lines.fxMissing', { year: entry.year })} />}
                  </td>
                  <td className="r" colSpan={2}>{entry.share === null && line.source === 'link' && entry.line_amount != null
                    ? t('portfolio:workspace.costs.breakdown.implicit') : entry.pct == null ? DASH : percentText(entry.pct, locale)}</td>
                </tr>
                <tr><td>{t('portfolio:workspace.costs.breakdown.share')}</td><td className="r">{amount(entry.amount)}</td><td className="r">{amount(entry.amount)}</td></tr>
                {entry.counted && <tr><td>{t('portfolio:workspace.costs.breakdown.deducted')}</td>{deduction('estimate')}{deduction('at_completion')}</tr>}
                <tr><td>{t('portfolio:workspace.costs.breakdown.netLine')}</td><td className="r">{amount(net.estimate)}</td><td className="r">{amount(net.at_completion)}</td></tr>
              </tbody>
            </table>
          );
        })}
        {candidates.map(id => (
          <Button key={id} variant="action" sx={{ alignSelf: 'flex-start' }} onClick={() => select(id)}>
            {t('portfolio:workspace.costs.funding.compare')}{candidates.length > 1 && ' · ' + names.get(id)}
          </Button>
        ))}
        {canOpen && <RouterLink className="kanap-link-teal" to={pathOf('budget', line)}>{ref ?? line.product_name}</RouterLink>}
      </Stack>
    </KanapDialog>
  );
}
