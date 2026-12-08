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
import { formatFigure } from '../figures';
import { effortTabSx } from './project/effortTabSx';

type Figures = { year: number; estimate: number; actual: number; at_completion: number };
type Days = { year: number; estimate_days: number; actual_days: number; at_completion_days: number };
type Person = {
  user_id: string;
  first_name: string;
  last_name: string;
  /** Null for a person with time on the record but no contributor page. */
  contributor_id: string | null;
  daily_rate: number | null;
  rate_origin: 'contributor' | 'employment_type' | 'none';
  years: Array<Figures & Days>;
};
type EffortLine = { category: 'it' | 'business'; days: number; amount: number; daily_rate: number | null };
type Block = { employment_type_id: string | null; years: Figures[]; people?: Person[]; efforts?: EffortLine[] };

/** `GET /portfolio/{projects|requests}/:id/costs`: a reader of the costs gets no `people`, `efforts` nor `unassigned`. */
export type TimeCosts = {
  view: 'reader' | 'detailed';
  currency: string;
  years: number[];
  employment_types: Array<{ id: string; name: string; is_system: boolean }>;
  blocks: Block[];
  totals: Figures[];
  unvalued: Days[];
  unassigned?: Days[];
};

type FigureKey = 'estimate' | 'actual' | 'at_completion';
const DAY_KEYS: Record<FigureKey, keyof Omit<Days, 'year'>> = {
  estimate: 'estimate_days',
  actual: 'actual_days',
  at_completion: 'at_completion_days',
};

const costsSx: SxProps<Theme> = (theme) => ({
  '& .kanap-cost-group td': { fontWeight: 500 },
  '& .kanap-cost-person td:first-of-type': { pl: '24px' },
  '& .kanap-cost-total td': { fontWeight: 500, borderBottom: 0 },
  '& .kanap-cost-meta': { fontSize: 12, color: theme.palette.kanap.text.tertiary, ml: '6px' },
  '& .kanap-cost-person a': { color: 'inherit', textDecoration: 'none' },
  '& .kanap-cost-person a:hover': { textDecoration: 'underline' },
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
 * Every amount comes from the server in whole units (each person's rounded once, blocks and totals
 * their sums), shown as such by `formatAmount`: the lines shown add up to the total shown.
 *
 * The Costs tab of a project (`kind="projects"`) or a request (`kind="requests"`): the cost of the
 * time, by contract type, with the persons and their daily cost in the detailed view. A request
 * shows its estimate only. Shown to whoever holds `portfolio_costs` (the page hides the tab otherwise).
 */
export default function CostsTab({ kind, id }: { kind: 'projects' | 'requests'; id: string }) {
  const { t } = useTranslation(['portfolio', 'common']);
  const { hasLevel } = useAuth();
  // As the reports that name a contributor: a link only where the page will open.
  const canOpenContributor = hasLevel('portfolio_settings', 'reader');
  const locale = useLocale();
  const catalogLocale = useCatalogLocale();
  const { data, error, isLoading } = useQuery<TimeCosts>({
    queryKey: ['portfolio-costs', kind, id],
    // The hours logged are dated in the reader's time zone, as on the time logged report.
    queryFn: async () => (await api.get(`/portfolio/${kind}/${id}/costs`, { params: { tz: viewerTimeZone() } })).data,
    enabled: !!id,
    // A daily cost, a contract type, time or an estimate changes elsewhere: read the costs again
    // each time the tab shows and when the window regains focus. The amounts shown stay until then.
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
  const currentYear = new Date().getFullYear();
  const [year, setYear] = React.useState(currentYear);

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
  const personRate = (person: Person, typeId: string | null) => {
    if (person.rate_origin !== 'none' && person.daily_rate != null) return rate(person.daily_rate, person.rate_origin);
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

  const unvalued = ofYear(data.unvalued);
  const unassigned = ofYear(data.unassigned);
  const hasUnvalued = columns.some((key) => (unvalued?.[DAY_KEYS[key]] ?? 0) > 0);
  const empty = data.blocks.length === 0 && !hasUnvalued;
  // Who holds the days not valued, for the detailed view: the persons at zero or without a cost, and nobody.
  const unvaluedNames = data.blocks.flatMap((block) => block.people ?? [])
    .filter((person) => !person.daily_rate && columns.some((key) => (ofYear(person.years)?.[DAY_KEYS[key]] ?? 0) > 0))
    .map((person) => `${person.first_name} ${person.last_name}`.trim());
  if (columns.some((key) => (unassigned?.[DAY_KEYS[key]] ?? 0) > 0)) unvaluedNames.push(t('portfolio:workspace.costs.rows.unassigned'));
  const unvaluedHint = data.view === 'detailed' && unvaluedNames.length
    ? t('portfolio:workspace.costs.rows.unvaluedWho', { names: unvaluedNames.join(', ') })
    : t('portfolio:workspace.costs.rows.unvaluedHint');

  return (
    <Box sx={[effortTabSx, costsSx] as SxProps<Theme>}>
      <Stack spacing={3}>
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

        <Box className="kanap-section">
          <Box className="kanap-section-head">
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Typography component="h2" className="kanap-section-title">{t('portfolio:workspace.costs.title')}</Typography>
              <InfoHint text={t(kind === 'requests' ? 'portfolio:workspace.costs.hintRequest' : 'portfolio:workspace.costs.hint')} placement="right" />
            </Box>
          </Box>
          {data.years.length > 1 && <YearTabs currentYear={shownYear} availableYears={data.years} onYearChange={setYear} />}
          {empty ? (
            <Typography className="kanap-text-tertiary" sx={{ fontSize: 13 }}>
              {t(kind === 'requests' ? 'portfolio:workspace.costs.emptyRequest' : 'portfolio:workspace.costs.empty')}
            </Typography>
          ) : (
            <table className="kanap-table">
              <thead>
                <tr>
                  <th>{t('portfolio:workspace.costs.columns.type')}</th>
                  {columns.map((key) => <th key={key} className="r">{columnLabel[key]}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.blocks.map((block) => (
                  <React.Fragment key={block.employment_type_id ?? 'none'}>
                    <tr className="kanap-cost-group">
                      <td>{typeName(block.employment_type_id)}</td>
                      {columns.map((key) => <td key={key} className="r">{amount(ofYear(block.years)?.[key])}</td>)}
                    </tr>
                    {(block.people ?? []).filter((person) => columns.some((key) => (ofYear(person.years)?.[DAY_KEYS[key]] ?? 0) > 0)).map((person) => {
                      const row = ofYear(person.years);
                      const name = `${person.first_name} ${person.last_name}`.trim();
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
                              {' · '}
                              {personRate(person, block.employment_type_id)}
                            </Box>
                          </td>
                          {columns.map((key) => <td key={key} className="r">{amount(row?.[key])}</td>)}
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
                  <tr>
                    <td className="kanap-text-tertiary">
                      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        {t('portfolio:workspace.costs.rows.unvalued')}
                        <InfoHint text={unvaluedHint} placement="right" />
                      </Box>
                    </td>
                    {columns.map((key) => <td key={key} className="r kanap-text-tertiary">{days(unvalued?.[DAY_KEYS[key]])}</td>)}
                  </tr>
                )}
                <tr className="kanap-cost-total">
                  <td>{t('portfolio:workspace.costs.rows.total', { currency: data.currency })}</td>
                  {columns.map((key) => <td key={key} className="r">{amount(ofYear(data.totals)?.[key])}</td>)}
                </tr>
              </tbody>
            </table>
          )}
        </Box>
      </Stack>
    </Box>
  );
}
