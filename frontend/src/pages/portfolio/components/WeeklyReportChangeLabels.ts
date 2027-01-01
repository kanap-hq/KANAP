import type { TFunction } from 'i18next';
import { formatShortDate } from '../../../lib/dateFormat';
import { formatFigure } from '../figures';

/**
 * Human labels for the columns the weekly report reports as changed.
 *
 * The wording is the one the item history already uses, so a change reads the same
 * in the report and in the item's former history feed: request and project columns come
 * from `activity.history.fields.*` (the labels the feed used before the History tab), task columns
 * from `workspace.task.history.fields.*` (the labels the task feed used before the History button).
 */
const PORTFOLIO_FIELD_KEYS: Record<string, string> = {
  name: 'name',
  purpose: 'purpose',
  current_situation: 'currentSituation',
  expected_benefits: 'expectedBenefits',
  risks: 'risks',
  feasibility_review: 'feasibilityReview',
  source_id: 'source',
  category_id: 'category',
  stream_id: 'stream',
  requestor_id: 'requestor',
  target_delivery_date: 'targetDeliveryDate',
  origin_task_id: 'originTask',
  // The task a request came from, by its label once the task is deleted with its budget line.
  origin_task: 'originTask',
  company_id: 'company',
  department_id: 'department',
  business_sponsor_id: 'businessSponsor',
  business_lead_id: 'businessLead',
  it_sponsor_id: 'itSponsor',
  it_lead_id: 'itLead',
  planned_start: 'plannedStart',
  planned_end: 'plannedEnd',
  deadline: 'deadline',
  not_before: 'notBefore',
  actual_start: 'actualStart',
  actual_end: 'actualEnd',
  converted_date: 'convertedDate',
  estimated_effort_it: 'estimatedEffortIt',
  estimated_effort_business: 'estimatedEffortBusiness',
  actual_effort_it: 'actualEffortIt',
  actual_effort_business: 'actualEffortBusiness',
  execution_progress: 'progress',
  priority_score: 'priorityScore',
  priority_override: 'priorityOverride',
  override_value: 'overrideValue',
  override_justification: 'overrideJustification',
  criteria_values: 'criteriaValues',
  scheduling_mode: 'schedulingMode',
  it_effort_allocation_mode: 'itEffortAllocationMode',
  business_effort_allocation_mode: 'businessEffortAllocationMode',
};

const TASK_FIELD_KEYS: Record<string, string> = {
  title: 'title',
  description: 'description',
  task_type_id: 'taskType',
  priority_level: 'priority',
  creator_id: 'requestor',
  assignee_user_id: 'assignee',
  due_date: 'dueDate',
  start_date: 'startDate',
  labels: 'labels',
  phase_id: 'phase',
  source_id: 'source',
  category_id: 'category',
  stream_id: 'stream',
  company_id: 'company',
  owner_ids: 'owners',
  viewer_ids: 'viewers',
  related_object_id: 'relatedTo',
  related_object_type: 'relatedTo',
  converted_to_request_id: 'convertedToRequest',
};

/** Columns whose label lives elsewhere: the report's own column, the History tab's field. */
const OTHER_FIELD_LABEL_KEYS: Record<string, string> = {
  origin: 'reports.weekly.columns.origin',
  converted_to_project_id: 'admin:auditLogs.fields.converted_to_project_id',
  baseline_start_date: 'admin:auditLogs.fields.baseline_start_date',
  baseline_end_date: 'admin:auditLogs.fields.baseline_end_date',
  baseline_effort_it: 'admin:auditLogs.fields.baseline_effort_it',
  baseline_effort_business: 'admin:auditLogs.fields.baseline_effort_business',
  created_by_id: 'admin:auditLogs.fields.created_by_id',
};

/**
 * Columns that hold a code, and where the words of its values are: the ones the project page, the
 * task page and the History tab show. The export keeps the same list (`CODED_VALUES`).
 */
const CODED_VALUE_KEYS: Record<string, string> = {
  scheduling_mode: 'workspace.project.schedulingModes',
  it_effort_allocation_mode: 'admin:auditLogs.values.allocationMode',
  business_effort_allocation_mode: 'admin:auditLogs.values.allocationMode',
  origin: 'origin',
  priority_level: 'priority',
};

/**
 * Columns that hold a quantity. The server reads the kind from the value, so a name such as `2026`
 * is a `number` too: only these columns are written as numbers. The export keeps the same list
 * (`QUANTITY_KEYS`).
 */
const QUANTITY_FIELDS = new Set([
  'estimated_effort_it',
  'estimated_effort_business',
  'actual_effort_it',
  'actual_effort_business',
  'baseline_effort_it',
  'baseline_effort_business',
  'execution_progress',
  'priority_score',
  'override_value',
]);

const humanize = (field: string): string =>
  field
    .replace(/_id$/, '')
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());

export type WeeklyReportEntity = 'request' | 'project' | 'task';

/** Translated label for one changed column, humanised as a last resort. */
export function getWeeklyFieldLabel(
  t: TFunction,
  entity: WeeklyReportEntity,
  field: string,
): string {
  if (entity === 'task') {
    const key = TASK_FIELD_KEYS[field];
    if (key) return t(`workspace.task.history.fields.${key}`);
    return humanize(field);
  }
  const key = PORTFOLIO_FIELD_KEYS[field];
  if (key) return t(`activity.history.fields.${key}`);
  if (OTHER_FIELD_LABEL_KEYS[field]) return t(OTHER_FIELD_LABEL_KEYS[field]);
  return humanize(field);
}

/** How the server shaped a changed value (`WeeklyChangeKind` in the weekly report service). */
export type WeeklyChangeKind = 'text' | 'date' | 'number' | 'boolean' | 'list' | 'ref';

/**
 * One changed value as the report cell writes it. The server sends the values ready to format:
 * a day as `YYYY-MM-DD`, a boolean as `true` / `false`, a list as its item count, a reference
 * as a name (`''` when the record is gone) and `null` for an empty value. A quantity reads as on
 * the project page, with the two decimals the columns may hold. A code reads with its word, or as
 * stored when it is unknown. A task the person does not read is "a task" (`taskHidden`). The export writes the same rules in the screen language on the
 * server (`formatExportChangeValue`).
 */
export function formatChangeValue(
  { key, kind, taskHidden }: { key: string; kind: WeeklyChangeKind; taskHidden?: true },
  value: string | null,
  t: TFunction,
  locale: string,
): string {
  if (value === null) return t('reports.weekly.changeValues.empty');
  if (taskHidden) return t('reports.hiddenTask');
  if (kind === 'ref' && value === '') return t('reports.weekly.changeValues.unknown');
  if (kind === 'boolean') return value === 'true' ? t('activity.history.values.yes') : t('activity.history.values.no');
  if (kind === 'list') return t('reports.weekly.changeValues.items', { count: Number(value) || 0 });
  if (kind === 'date') return formatShortDate(value, locale) || value;
  if (kind === 'number' && QUANTITY_FIELDS.has(key)) return formatFigure(Number(value), locale, 2);
  const codedKey = CODED_VALUE_KEYS[key];
  return codedKey ? t(`${codedKey}.${value}`, { defaultValue: value }) : value;
}
