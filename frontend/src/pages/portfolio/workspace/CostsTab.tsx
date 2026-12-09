import React from 'react';
import { Box, Stack, Tooltip, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import api from '../../../api';
import { useAuth } from '../../../auth/AuthContext';
import YearTabs from '../../../components/navigation/YearTabs';
import InfoHint from '../../../components/workspace/InfoHint';
import { formatAmount, formatDecimal } from '../../../i18n/formatters';
import { viewerTimeZone } from '../../../lib/viewerTimeZone';
import { useLocale } from '../../../i18n/useLocale';
import { useCatalogLocale } from '../../../hooks/useLocalizedTaskTypes';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { employmentTypeLabel } from '../../../utils/employmentTypeLocalization';
import { getDotColor } from '../../../utils/statusColors';
import { useBudgetColumns } from '../../../hooks/useBudgetColumns';
import { DASH, refOf } from '../../../components/workspace/relations/helpers';
import { formatFigure } from '../figures';
import { effortTabSx } from './project/effortTabSx';
import CostLinesSection, { FxMissingMark } from './CostLinesSection';
import CostItemsSection from './CostItemsSection';
import CostBudgetBand from './CostBudgetBand';
import { COSTS_QUERY_KEY, personName, type CostPerson, type Days, type Figures, type RecordCosts } from './costsTypes';

type Person = CostPerson;

type FigureKey = 'estimate' | 'actual' | 'at_completion';
const DAY_KEYS: Record<FigureKey, keyof Omit<Days, 'year'>> = {
  estimate: 'estimate_days',
  actual: 'actual_days',
  at_completion: 'at_completion_days',
};

const costsSx: SxProps<Theme> = (theme) => ({
  '& .kanap-cost-group td': { fontWeight: 500 },
  '& .kanap-cost-block td:first-of-type': { pl: '16px' },
  '& .kanap-cost-person td:first-of-type': { pl: '32px' },
  '& .kanap-cost-total td': { fontWeight: 500, borderBottom: 0 },
  '& .kanap-cost-meta': { fontSize: 12, color: theme.palette.kanap.text.tertiary, ml: '6px' },
  '& .kanap-cost-person a': { color: 'inherit', textDecoration: 'none' },
  '& .kanap-cost-person a:hover': { textDecoration: 'underline' },
  '& a.kanap-cost-link': { color: 'inherit', textDecoration: 'none' },
  '& a.kanap-cost-link:hover': { textDecoration: 'underline' },
  // The size and colour of the warning beside a name in the dependencies table of an asset.
  '& .kanap-cost-missing': {
    fontSize: 14,
    color: getDotColor('warning', theme.palette.mode),
    verticalAlign: 'text-bottom',
    borderRadius: '2px',
    outline: 'none',
  },
  '& .kanap-cost-missing:focus-visible': { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: '1px' },
});

const sumOf = (rows: Figures[], key: FigureKey) => rows.reduce((sum, row) => sum + row[key], 0);

/**
 * Every amount comes from the server in whole units (each person's rounded once, each line's part
 * once, groups and totals their sums), shown as such by `formatAmount`: the rows shown add up to the
 * total shown.
 *
 * The Costs tab of a project (`kind="projects"`) or a request (`kind="requests"`), year by year:
 * - the summary: the cost of the time by contract type (the persons, their daily cost and whether a
 *   budget line covers them, in the detailed view), then the budget lines and the entered costs by
 *   cost nature, the linked lines outside the reader's access on one row, the total;
 * - the budget lines with their share, and the entered costs, with their gestures for a member of the
 *   costs (`CostLinesSection`, `CostItemsSection`).
 * A project's band shows its budget, actual, cost at completion and variance (`CostBudgetBand`).
 * A request shows its estimate only, and no one is covered there. Shown to whoever holds
 * `portfolio_costs` (the page hides the tab otherwise).
 */
export default function CostsTab({ kind, id, status }: {
  kind: 'projects' | 'requests';
  id: string;
  /** A project's status, from its record: why its budget is not frozen yet. */
  status?: string;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const { hasLevel } = useAuth();
  // As the reports that name a contributor: a link only where the page will open.
  const canOpenContributor = hasLevel('portfolio_settings', 'reader');
  // D7: a member of the costs writes; linking a line also needs to read it in the budget.
  const canWrite = hasLevel('portfolio_costs', 'member');
  const canLink = canWrite && hasLevel('budget', 'reader');
  // As a contributor's name: a line opens only for whoever may open it in the budget.
  const canOpenLines = hasLevel('budget', 'reader');
  const locale = useLocale();
  const catalogLocale = useCatalogLocale();
  const budgetColumns = useBudgetColumns();
  const { data, error, isLoading } = useQuery<RecordCosts>({
    queryKey: [...COSTS_QUERY_KEY, kind, id],
    // The hours logged are dated in the reader's time zone, as on the time logged report.
    queryFn: async () => (await api.get(`/portfolio/${kind}/${id}/costs`, { params: { tz: viewerTimeZone() } })).data,
    enabled: !!id,
    // A daily cost, a contract type, time, an estimate or a budget line changes elsewhere: read the
    // costs again each time the tab shows and when the window regains focus. The amounts shown stay
    // until then.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
  const currentYear = new Date().getFullYear();
  const [year, setYear] = React.useState(currentYear);
  const [writeError, setWriteError] = React.useState<string | null>(null);

  if (isLoading) return null;
  if (error || !data) {
    return <Typography color="error" variant="body2">{getApiErrorMessage(error, t, t('portfolio:workspace.costs.loadError'))}</Typography>;
  }

  const columns: FigureKey[] = kind === 'requests' ? ['estimate'] : ['estimate', 'actual', 'at_completion'];
  const columnLabel: Record<FigureKey, string> = {
    estimate: t('portfolio:workspace.costs.figures.estimate'),
    actual: t('portfolio:workspace.costs.figures.actual'),
    at_completion: t('portfolio:workspace.costs.figures.atCompletion'),
  };
  const shownYear = data.years.includes(year) ? year : data.years[data.years.length - 1];
  const ofYear = <T extends { year: number }>(rows: T[] | undefined) => rows?.find((row) => row.year === shownYear);
  const amount = (value: number | undefined) => formatAmount(value ?? 0, locale);
  const days = (value: number | undefined) => t('portfolio:workspace.project.effort.values.mdValue', { value: formatFigure(value ?? 0, locale, 1) });
  const typeName = (typeId: string | null) => {
    const type = data.employment_types.find((candidate) => candidate.id === typeId);
    return type ? employmentTypeLabel(type, catalogLocale, data.employment_types) : t('portfolio:workspace.costs.rows.noType');
  };
  const natureName = (categoryId: string | null) => (categoryId == null
    ? t('portfolio:workspace.costs.rows.unclassified')
    : data.nature_dimension?.values.find((value) => value.id === categoryId)?.name ?? t('portfolio:workspace.costs.rows.unclassified'));
  const rate = (value: number | null, origin: Person['rate_origin']) => {
    if (value == null || origin === 'none') return t('portfolio:workspace.costs.rate.none');
    if (value === 0) return t('portfolio:workspace.costs.rate.zero');
    return t('portfolio:workspace.costs.rate.perDay', { amount: formatDecimal(value, locale, 2), currency: data.currency });
  };
  /**
   * A person's daily cost, or a warning alone when they lack one: no contributor page, no contract
   * type nor cost of their own, or a contract type without a cost. Its tooltip, opened on hover and
   * on focus, says what is missing and is its accessible name.
   */
  /** The rate the year shown is valued at, and where it comes from; the person's own for an answer without it. */
  const rateOfYear = (person: Person): { dailyRate: number | null; origin: Person['rate_origin'] } => {
    const entry = ofYear(person.years);
    return entry && entry.day_rate !== undefined
      ? { dailyRate: entry.day_rate, origin: entry.day_rate_origin ?? 'none' }
      : { dailyRate: person.daily_rate, origin: person.rate_origin };
  };
  const personRate = (person: Person, typeId: string | null) => {
    const { dailyRate, origin } = rateOfYear(person);
    if (origin !== 'none' && dailyRate != null) return rate(dailyRate, origin);
    // A row of the line whose currency has no exchange rate: the line's mark.
    if (origin === 'line') return <FxMissingMark text={t('portfolio:workspace.costs.lines.fxMissing', { year: shownYear })} />;
    // Valued at a row of a line out of the reader's view: no rate, no warning (the cover says where it comes from).
    if (person.covered_by_hidden) return null;
    const hint = !person.contributor_id
      ? t('portfolio:workspace.costs.rate.notContributorHint')
      : typeId
        ? t('portfolio:workspace.costs.rate.typeWithoutCostHint', { type: typeName(typeId) })
        : t('portfolio:workspace.costs.rate.noTypeHint');
    return (
      <Tooltip title={hint} placement="top">
        <WarningAmberOutlinedIcon tabIndex={0} role="img" aria-hidden={false} className="kanap-cost-missing" />
      </Tooltip>
    );
  };
  /**
   * A covered person (D9): the lines the reader reads that cover them, by reference; covered only by
   * lines outside the reader's access, said without a name (P34).
   */
  const coverage = (person: Person) => {
    if (!person.covered) return null;
    if (person.covered_by_hidden) return t('portfolio:workspace.costs.rows.coveredByHidden');
    const refs = data.lines
      .filter((line) => line.covered_user_ids?.includes(person.user_id))
      .map((line) => refOf('budget', line.item_number) ?? line.product_name);
    return refs.length ? t('portfolio:workspace.costs.rows.coveredBy', { lines: refs.join(', ') }) : null;
  };

  const unvalued = ofYear(data.unvalued);
  const unassigned = ofYear(data.unassigned);
  const hasUnvalued = columns.some((key) => (unvalued?.[DAY_KEYS[key]] ?? 0) > 0);
  const hasTime = data.blocks.length > 0 || hasUnvalued;
  // The budget lines (what they count) and the entered costs apart, each by cost nature, for the year.
  const natureRows = (origin: 'lines' | 'items') => data.natures
    .filter((group) => group.origin === origin)
    .map((group) => {
      const entry = ofYear(group.years);
      return { categoryId: group.category_id, amount: entry?.amount ?? 0, atCompletion: entry?.at_completion ?? entry?.amount ?? 0 };
    })
    .filter((row) => row.amount !== 0 || row.atCompletion !== 0);
  const lineRows = natureRows('lines');
  const itemRows = natureRows('items');
  const hidden = data.hidden_lines;
  // What the lines outside the reader's access count, once the members they cover are valued on their own.
  const hiddenEntry = ofYear(hidden?.years);
  const hiddenCounted = { amount: hiddenEntry?.counted?.estimate ?? hiddenEntry?.amount ?? 0, atCompletion: hiddenEntry?.counted?.at_completion ?? hiddenEntry?.amount ?? 0 };
  const sumOfRows = (rows: Array<{ amount: number; atCompletion: number }>) => rows.reduce(
    (acc, row) => ({ amount: acc.amount + row.amount, atCompletion: acc.atCompletion + row.atCompletion }),
    { amount: 0, atCompletion: 0 },
  );
  const linesSum = sumOfRows([...lineRows, ...(hidden ? [hiddenCounted] : [])]);
  const itemsSum = sumOfRows(itemRows);
  const hasLines = lineRows.length > 0 || !!hidden;
  const hasItems = itemRows.length > 0;
  const empty = !hasTime && !hasLines && !hasItems;
  // Who holds the days not valued, for the detailed view: the persons at zero or without a cost, and nobody.
  const unvaluedNames = data.blocks.flatMap((block) => block.people ?? [])
    .filter((person) => (person.covered_by_hidden && rateOfYear(person).dailyRate == null
      // Valued out of view: only the logged days that came to nothing.
      ? (ofYear(person.years)?.actual_days ?? 0) > 0 && !ofYear(person.years)?.actual
      : !rateOfYear(person).dailyRate && columns.some((key) => (ofYear(person.years)?.[DAY_KEYS[key]] ?? 0) > 0)))
    .map((person) => personName(person));
  if (columns.some((key) => (unassigned?.[DAY_KEYS[key]] ?? 0) > 0)) unvaluedNames.push(t('portfolio:workspace.costs.rows.unassigned'));
  const unvaluedHint = data.view === 'detailed' && unvaluedNames.length
    ? t('portfolio:workspace.costs.rows.unvaluedWho', { names: unvaluedNames.join(', ') })
    : t('portfolio:workspace.costs.rows.unvaluedHint');
  // The purchases are not followed (D8): no actual outside the time.
  const otherCells = (estimate: number, atCompletion = estimate) => columns.map((key) => (
    <td key={key} className="r">{key === 'actual' ? DASH : amount(key === 'at_completion' ? atCompletion : estimate)}</td>
  ));
  const teamNames = new Map((data.team ?? []).map((member) => [member.user_id, personName(member)]));
  const readColumn = (() => {
    try {
      return budgetColumns.label(data.budget_column.key);
    } catch {
      return data.budget_column.label;
    }
  })();

  return (
    <Box sx={[effortTabSx, costsSx] as SxProps<Theme>}>
      <Stack spacing={3}>
        {kind === 'projects' && data.budget ? (
          <CostBudgetBand id={id} status={status} data={data} budget={data.budget} typeName={typeName} onError={setWriteError} />
        ) : (
          <Box className="kanap-effort-overview">
            {columns.map((key) => (
              <Box key={key} className="kanap-ov-group">
                <Box className="kanap-ov-main">
                  <Box component="span" className="kanap-ov-label">{columnLabel[key]}</Box>
                  <Box component="span" className="kanap-ov-val">{`${amount(sumOf(data.totals, key))} ${data.currency}`}</Box>
                </Box>
              </Box>
            ))}
          </Box>
        )}

        <Box className="kanap-section">
          {data.years.length > 1 && <YearTabs currentYear={shownYear} availableYears={data.years} onYearChange={setYear} />}
          {writeError && <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>{writeError}</Typography>}
          {empty ? (
            <Typography className="kanap-text-tertiary" sx={{ fontSize: 13 }}>
              {t(kind === 'requests' ? 'portfolio:workspace.costs.emptyRequest' : 'portfolio:workspace.costs.empty')}
            </Typography>
          ) : (
            <table className="kanap-table">
              <thead>
                <tr>
                  <th>{t('portfolio:workspace.costs.columns.nature')}</th>
                  {columns.map((key) => <th key={key} className="r">{columnLabel[key]}</th>)}
                </tr>
              </thead>
              <tbody>
                {hasTime && (
                  <tr className="kanap-cost-group">
                    <td>
                      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        {t('portfolio:workspace.costs.rows.time')}
                        <InfoHint text={t(kind === 'requests' ? 'portfolio:workspace.costs.hintRequest' : 'portfolio:workspace.costs.hint')} placement="right" />
                      </Box>
                    </td>
                    {columns.map((key) => <td key={key} className="r">{amount(ofYear(data.time_totals)?.[key])}</td>)}
                  </tr>
                )}
                {data.blocks.map((block) => (
                  <React.Fragment key={block.employment_type_id ?? 'none'}>
                    <tr className="kanap-cost-block">
                      <td>{typeName(block.employment_type_id)}</td>
                      {columns.map((key) => <td key={key} className="r">{amount(ofYear(block.years)?.[key])}</td>)}
                    </tr>
                    {(block.people ?? []).filter((person) => columns.some((key) => (ofYear(person.years)?.[DAY_KEYS[key]] ?? 0) > 0)).map((person) => {
                      const row = ofYear(person.years);
                      const name = personName(person);
                      const covered = coverage(person);
                      return (
                        <tr key={person.user_id} className="kanap-cost-person">
                          <td>
                            {person.contributor_id && canOpenContributor
                              ? <RouterLink to={`/portfolio/contributors/${person.contributor_id}`}>{name}</RouterLink>
                              : name}
                            <Box component="span" className="kanap-cost-meta">
                              {t('portfolio:workspace.costs.personDays', {
                                estimate: days(row?.estimate_days),
                                actual: days(row?.actual_days),
                              })}
                              {(() => {
                                const shown = personRate(person, block.employment_type_id);
                                return shown == null ? null : <>{' · '}{shown}</>;
                              })()}
                              {person.rate_row_missing_years?.includes(shownYear) && (
                                <>
                                  {' '}
                                  <Tooltip title={t('portfolio:workspace.costs.rate.rowMissingHint', { year: shownYear })} placement="top">
                                    <WarningAmberOutlinedIcon
                                      tabIndex={0}
                                      role="img"
                                      aria-hidden={false}
                                      aria-label={t('portfolio:workspace.costs.rate.rowMissingHint', { year: shownYear })}
                                      className="kanap-cost-missing"
                                    />
                                  </Tooltip>
                                </>
                              )}
                              {covered && ` · ${covered}`}
                            </Box>
                          </td>
                          {columns.map((key) => (
                            <td key={key} className="r">
                              {key === 'actual' && row?.fx_missing && <><FxMissingMark text={t('portfolio:workspace.costs.lines.fxMissing', { year: shownYear })} />{' '}</>}
                              {amount(row?.[key])}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                    {(block.efforts ?? []).map((line) => (
                      <tr key={line.category} className="kanap-cost-person">
                        <td>
                          {t(`portfolio:dialogs.effortAllocation.effortTypes.${line.category}`)}
                          <Box component="span" className="kanap-cost-meta">
                            {t('portfolio:workspace.costs.effortMeta', {
                              days: days(line.days),
                              rate: rate(line.daily_rate, line.daily_rate == null ? 'none' : 'employment_type'),
                            })}
                          </Box>
                        </td>
                        <td className="r">{amount(line.amount)}</td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
                {hasUnvalued && (
                  <tr className="kanap-cost-block">
                    <td className="kanap-text-tertiary">
                      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        {t('portfolio:workspace.costs.rows.unvalued')}
                        <InfoHint text={unvaluedHint} placement="right" />
                      </Box>
                    </td>
                    {columns.map((key) => <td key={key} className="r kanap-text-tertiary">{days(unvalued?.[DAY_KEYS[key]])}</td>)}
                  </tr>
                )}
                {hasLines && (
                  <tr className="kanap-cost-group">
                    <td>{t('portfolio:workspace.costs.lines.title')}</td>
                    {otherCells(linesSum.amount, linesSum.atCompletion)}
                  </tr>
                )}
                {data.nature_dimension && lineRows.map((row) => (
                  <tr key={`lines-${row.categoryId ?? 'none'}`} className="kanap-cost-block">
                    <td>{natureName(row.categoryId)}</td>
                    {otherCells(row.amount, row.atCompletion)}
                  </tr>
                ))}
                {hidden && (
                  <tr className="kanap-cost-block">
                    <td>
                      {t('portfolio:workspace.costs.rows.hiddenLines', { count: hidden.count })}
                      {hidden.fx_missing && <>{' '}<FxMissingMark text={t('portfolio:workspace.costs.lines.fxMissingHidden')} /></>}
                    </td>
                    {otherCells(hiddenCounted.amount, hiddenCounted.atCompletion)}
                  </tr>
                )}
                {hasItems && (
                  <tr className="kanap-cost-group">
                    <td>{t('portfolio:workspace.costs.items.title')}</td>
                    {otherCells(itemsSum.amount, itemsSum.atCompletion)}
                  </tr>
                )}
                {data.nature_dimension && itemRows.map((row) => (
                  <tr key={`items-${row.categoryId ?? 'none'}`} className="kanap-cost-block">
                    <td>{natureName(row.categoryId)}</td>
                    {otherCells(row.amount, row.atCompletion)}
                  </tr>
                ))}
                <tr className="kanap-cost-total">
                  <td>{t('portfolio:workspace.costs.rows.total', { currency: data.currency })}</td>
                  {columns.map((key) => <td key={key} className="r">{amount(ofYear(data.totals)?.[key])}</td>)}
                </tr>
              </tbody>
            </table>
          )}
        </Box>

        <CostLinesSection
          kind={kind}
          id={id}
          data={data}
          year={shownYear}
          columnLabel={readColumn}
          canWrite={canWrite}
          canLink={canLink}
          canOpenLines={canOpenLines}
          teamNames={teamNames}
          typeName={typeName}
          onError={setWriteError}
        />
        <CostItemsSection
          kind={kind}
          id={id}
          data={data}
          year={shownYear}
          canWrite={canWrite}
          natureName={natureName}
          onError={setWriteError}
        />
      </Stack>
    </Box>
  );
}
