import type { RecordHistoryRecord } from '../../record-history.inventory';
import type { HistoryFields } from '../field-rules';
import { hidden, hiddenChanged, shown } from '../field-rules';
import { PORTFOLIO_READER_REQUIREMENTS } from '../../../portfolio/portfolio-reader-requirements';

/**
 * A contributor (Portfolio › Contributors, `MEM-n`): its page, its own audit label and its
 * allow-list. It has no child: the skills and the areas of expertise are columns of the same row.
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
  children: {},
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
  // The team and the contract type are portfolio settings with no reference family: the entry says
  // that they changed, and the audit log detail names them (`SETTING_NAMES`, audit-references.ts).
  team_id: hiddenChanged('portfolio team setting: no reference family', 'teamChanged'),
  employment_type_id: hiddenChanged('contract type setting: no reference family', 'contractTypeChanged'),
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

/** The allow-list of the contributor. */
export const portfolioTeamMemberConfigsFields: Readonly<Record<string, HistoryFields>> = {
  portfolio_team_member_configs: CONTRIBUTOR_FIELDS,
};
