import React from 'react';
import { Box, Stack, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import ProjectCosts from './ProjectCosts';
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
import { formatFigure } from '../figures';
import { effortTabSx } from './project/effortTabSx';
import CostLinesSection, { FxMissingMark } from './CostLinesSection';
import CostItemsSection from './CostItemsSection';

import { COSTS_QUERY_KEY, personName, type CostPerson, type RecordCosts } from './costsTypes';

type Person = CostPerson;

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

/** Projects group each person with their financing. Requests have only estimates by team and nature. */
export default function CostsTab({ kind, id, status }: {
  kind: 'projects' | 'requests';
  id: string;
  /** A project's status, from its record: why its budget is not frozen yet. */
  status?: string;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const { hasLevel } = useAuth();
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

  const typeName = (typeId: string | null) => {
    const type = data.employment_types.find((candidate) => candidate.id === typeId);
    return type ? employmentTypeLabel(type, catalogLocale, data.employment_types) : t('portfolio:workspace.costs.rows.noType');
  };
  const natureName = (categoryId: string | null) => (categoryId == null
    ? t('portfolio:workspace.costs.rows.unclassified')
    : data.nature_dimension?.values.find((value) => value.id === categoryId)?.name ?? t('portfolio:workspace.costs.rows.unclassified'));
  const teamNames = new Map((data.team ?? []).map((member) => [member.user_id, personName(member)]));
  const readColumn = (() => {
    try {
      return budgetColumns.label(data.budget_column.key);
    } catch {
      return data.budget_column.label;
    }
  })();

  if (kind === 'projects') {
    return (
      <Box sx={[effortTabSx, costsSx] as SxProps<Theme>}>
        <ProjectCosts key={id} id={id} data={data} status={status} columnLabel={readColumn}
          typeName={typeName} natureName={natureName} canWrite={canWrite} canLink={canLink} canOpenLines={canOpenLines} />
      </Box>
    );
  }

  const estimateLabel = t('portfolio:workspace.costs.figures.estimate');
  const shownYear = data.years.includes(year) ? year : data.years[data.years.length - 1];
  const ofYear = <T extends { year: number }>(rows: T[] | undefined) => rows?.find((row) => row.year === shownYear);
  const amount = (value: number | undefined) => formatAmount(value ?? 0, locale);
  const days = (value: number | undefined) => t('portfolio:workspace.project.effort.values.mdValue', { value: formatFigure(value ?? 0, locale, 1) });
  const rate = (value: number | null, origin: Person['rate_origin']) => {
    if (value == null || origin === 'none') return t('portfolio:workspace.costs.rate.none');
    if (value === 0) return t('portfolio:workspace.costs.rate.zero');
    return t('portfolio:workspace.costs.rate.perDay', { amount: formatDecimal(value, locale, 2), currency: data.currency });
  };
  const unvalued = ofYear(data.unvalued);
  const hasUnvalued = (unvalued?.estimate_days ?? 0) > 0;
  const hasTime = data.blocks.length > 0 || hasUnvalued;
  // The budget lines (what they count) and the entered costs apart, each by cost nature, for the year.
  const natureRows = (origin: 'lines' | 'items') => data.natures
    .filter(group => group.origin === origin)
    .map(group => ({ categoryId: group.category_id, amount: ofYear(group.years)?.amount ?? 0 }))
    .filter(row => row.amount !== 0);
  const lineRows = natureRows('lines');
  const itemRows = natureRows('items');
  const hidden = data.hidden_lines;
  const hiddenEntry = ofYear(hidden?.years);
  const hiddenAmount = hiddenEntry?.counted?.estimate ?? hiddenEntry?.amount ?? 0;
  const linesSum = lineRows.reduce((sum, row) => sum + row.amount, hiddenAmount);
  const itemsSum = itemRows.reduce((sum, row) => sum + row.amount, 0);
  const hasLines = lineRows.length > 0 || !!hidden;
  const hasItems = itemRows.length > 0;
  const empty = !hasTime && !hasLines && !hasItems;
  const unvaluedHint = t('portfolio:workspace.costs.rows.unvaluedHint');
  // The purchases are not followed (D8): no actual outside the time.
  const otherCells = (estimate: number) => <td className="r">{amount(estimate)}</td>;
  return (
    <Box sx={[effortTabSx, costsSx] as SxProps<Theme>}>
      <Stack spacing={3}>
        <Box className="kanap-effort-overview">
          <Box className="kanap-ov-group">
            <Box className="kanap-ov-main">
              <Box component="span" className="kanap-ov-label">{estimateLabel}</Box>
              <Box component="span" className="kanap-ov-val">{amount(data.totals.reduce((sum, r) => sum + r.estimate, 0))} {data.currency}</Box>
            </Box>
          </Box>
        </Box>

        <Box className="kanap-section">
          {data.years.length > 1 && <YearTabs currentYear={shownYear} availableYears={data.years} onYearChange={setYear} />}
          {writeError && <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>{writeError}</Typography>}
          {empty ? (
            <Typography className="kanap-text-tertiary" sx={{ fontSize: 13 }}>
              {t('portfolio:workspace.costs.emptyRequest')}
            </Typography>
          ) : (
            <table className="kanap-table">
              <thead>
                <tr>
                  <th>{t('portfolio:workspace.costs.columns.nature')}</th>
                  <th className="r">{estimateLabel}</th>
                </tr>
              </thead>
              <tbody>
                {hasTime && (
                  <tr className="kanap-cost-group">
                    <td>
                      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        {t('portfolio:workspace.costs.rows.time')}
                        <InfoHint text={t('portfolio:workspace.costs.hintRequest')} placement="right" />
                      </Box>
                    </td>
                    <td className="r">{amount(ofYear(data.time_totals)?.estimate)}</td>
                  </tr>
                )}
                {data.blocks.map((block) => (
                  <React.Fragment key={block.employment_type_id ?? 'none'}>
                    <tr className="kanap-cost-block">
                      <td>{typeName(block.employment_type_id)}</td>
                      <td className="r">{amount(ofYear(block.years)?.estimate)}</td>
                    </tr>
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
                    <td className="r kanap-text-tertiary">{days(unvalued?.estimate_days)}</td>
                  </tr>
                )}
                {hasLines && (
                  <tr className="kanap-cost-group">
                    <td>{t('portfolio:workspace.costs.lines.title')}</td>
                    {otherCells(linesSum)}
                  </tr>
                )}
                {data.nature_dimension && lineRows.map((row) => (
                  <tr key={`lines-${row.categoryId ?? 'none'}`} className="kanap-cost-block">
                    <td>{natureName(row.categoryId)}</td>
                    {otherCells(row.amount)}
                  </tr>
                ))}
                {hidden && (
                  <tr className="kanap-cost-block">
                    <td>
                      {t('portfolio:workspace.costs.rows.hiddenLines', { count: hidden.count })}
                      {hidden.fx_missing && <>{' '}<FxMissingMark text={t('portfolio:workspace.costs.lines.fxMissingHidden')} /></>}
                    </td>
                    {otherCells(hiddenAmount)}
                  </tr>
                )}
                {hasItems && (
                  <tr className="kanap-cost-group">
                    <td>{t('portfolio:workspace.costs.items.title')}</td>
                    {otherCells(itemsSum)}
                  </tr>
                )}
                {data.nature_dimension && itemRows.map((row) => (
                  <tr key={`items-${row.categoryId ?? 'none'}`} className="kanap-cost-block">
                    <td>{natureName(row.categoryId)}</td>
                    {otherCells(row.amount)}
                  </tr>
                ))}
                <tr className="kanap-cost-total">
                  <td>{t('portfolio:workspace.costs.rows.total', { currency: data.currency })}</td>
                  <td className="r">{amount(ofYear(data.totals)?.estimate)}</td>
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
