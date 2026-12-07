import type { RecordHistoryRecord } from '../../record-history.inventory';
import type { HistoryFields } from '../field-rules';
import { hidden, hiddenChanged, shown } from '../field-rules';
import { PORTFOLIO_READER_REQUIREMENTS } from '../../../portfolio/portfolio-reader-requirements';

/**
 * A contributor (Portfolio › Contributors, `MEM-n`): its page, its own audit label and its
 * allow-list. The skills and the areas of expertise are columns of the same row. Its one child is
 * the person's own daily rate (`portfolio_cost_rates`, written with the contributor as `record_id`),
 * payroll data: closed to whoever lacks `portfolio_costs:contributor`, whatever opens the page.
 *
 * The page of another person's contributor opens with the portfolio settings at reader level; the
 * person's own page (`/portfolio/contributors/me`) opens with any right of the portfolio, and so
 * does its history (`ownRecord`).
 */
export const portfolioTeamMemberConfigsRecord = {
  table: 'portfolio_team_member_configs',
  module: 'portfolio_settings',
  level: 'reader',
  ownRecord: { column: 'user_id', anyOf: PORTFOLIO_READER_REQUIREMENTS },
  auditLabels: ['portfolio_team_member_configs'],
  family: 'contributor',
  children: { portfolio_cost_rates: 'cost_rate' },
  childReads: { portfolio_cost_rates: 'record' },
  childRights: { portfolio_cost_rates: { resource: 'portfolio_costs', level: 'contributor' } },
  explicitParentLabels: [],
  exclusions: [],
} as const satisfies RecordHistoryRecord;

/** A contributor, as its page shows it. */
const CONTRIBUTOR_FIELDS: HistoryFields = {
  project_availability: shown(),
  manager_user_id: shown('user'),
  default_source_id: shown('portfolio_source'),
  default_category_id: shown('portfolio_category'),
  default_stream_id: shown('portfolio_stream'),
  default_company_id: shown('company'),
  // The team and the contract type, by their names as the page shows them.
  team_id: shown('portfolio_team'),
  employment_type_id: shown('portfolio_employment_type'),
  // Free text and lists of ids: the entry says that they changed, never their content.
  notes: hiddenChanged('contributor notes: free text', 'notesChanged'),
  skills: hiddenChanged('skill ids with their levels, read on the Skills tab', 'skillsChanged'),
  areas_of_expertise: hiddenChanged('list of free texts kept on the row', 'areasOfExpertiseChanged'),
  // Who owns the manager (the directory or a person): it follows the manager, which carries the change.
  manager_source: hidden('origin of the manager, which the manager field carries'),
  user_id: hidden('the person the contributor is, named by the page', 'user'),
  item_number: hidden('business reference, named by the page'),
  id: hidden('identity'),
  tenant_id: hidden('tenancy'),
  created_at: hidden('timestamp'),
  updated_at: hidden('timestamp'),
};

/**
 * A daily rate: the amount, and its target. A person's row names the person (the page already does);
 * a contract type's row is not a child of a contributor and shows on the contract types page.
 */
const COST_RATE_FIELDS: HistoryFields = {
  daily_rate: shown(),
  employment_type_id: shown('portfolio_employment_type'),
  user_id: hidden('the person the contributor is, named by the page', 'user'),
};

/** The allow-list of the contributor, and of its daily rate. */
export const portfolioTeamMemberConfigsFields: Readonly<Record<string, HistoryFields>> = {
  portfolio_team_member_configs: CONTRIBUTOR_FIELDS,
  portfolio_cost_rates: COST_RATE_FIELDS,
};
