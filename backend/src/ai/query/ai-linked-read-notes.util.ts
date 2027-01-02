import type { AiExecutionContextWithManager } from '../ai.types';
import type { AiQueryEntityType, AiWithheldField } from './ai-filter.types';
import type { AiReadProbe } from './registries';
import { resolveAiParticipationAccessScope } from './ai-query-scope.util';

/**
 * The fields of a list or an aggregate that name another module's records (their column, their
 * filter, their sort and their group): the task's and the incident's linked applications, the
 * incident's count of tasks, and the phase and classification of the task's project, which follow a
 * Business Contributor's participation; the contract of a budget line and the
 * business process of an interface, read whole or not at all.
 */
const LINKED_FIELDS: Partial<Record<AiQueryEntityType, Record<string, 'applications' | 'projects' | 'tasks' | 'contracts' | 'business_processes'>>> = {
  tasks: { application: 'applications', phase: 'projects', project_stream: 'projects', project_category: 'projects' },
  incidents: { application: 'applications', task_count: 'tasks' },
  budget_lines: { contract: 'contracts' },
  interfaces: { business_process: 'business_processes' },
};

/** The other names a call may give the linked application field (the registries' aliases). */
const FIELD_ALIASES: Record<string, string> = { application_id: 'application', app: 'application', linked_application: 'application' };

/**
 * What a list or an aggregate says of its linked records when the person reads only part of
 * them, so that the answer never turns a missing read into "none": `fields_withheld` when the
 * module is not read, `fields_partial` for a Business Contributor, whose rows, filters and groups
 * hold the records of their participation only. `fields`: the fields the call touches (all of
 * the family's when omitted). Nothing for a person who reads every one of them.
 */
export async function aiLinkedReadNotes(
  context: AiExecutionContextWithManager,
  entityType: AiQueryEntityType,
  canRead: AiReadProbe,
  fields?: Array<string | null | undefined>,
): Promise<{ fields_withheld?: AiWithheldField[]; fields_partial?: AiWithheldField[] }> {
  const linked = LINKED_FIELDS[entityType];
  if (!linked) return {};
  const touched = fields ? new Set(fields.filter((field): field is string => !!field).map((field) => FIELD_ALIASES[field] ?? field)) : null;
  const withheld: AiWithheldField[] = [];
  const partial: AiWithheldField[] = [];
  for (const [field, family] of Object.entries(linked)) {
    if (touched && !touched.has(field)) continue;
    const records = family.replace('_', ' ');
    if (!(await canRead(family))) {
      withheld.push({
        field,
        reason: `This person does not read ${records}: the ${records} linked to each record are not read here, which does not mean there are none: a record is not "without ${records}".`,
      });
    } else if (await resolveAiParticipationAccessScope(context, family)) {
      partial.push({
        field,
        reason: `This person reads only the ${family} they take part in (Business Contributor): rows, filters and groups name those only. `
          + `A record shown without ${family}, or counted in the group without one (null key), may be linked to ${family} they do not read: it is not "without ${family}".`,
      });
    }
  }
  return { ...(withheld.length ? { fields_withheld: withheld } : {}), ...(partial.length ? { fields_partial: partial } : {}) };
}

/**
 * A task converted into a request the person does not read (`converted_request_hidden`): the task is
 * converted, and the answer must say so without naming the request (task detail and context).
 */
export const AI_TASK_CONVERTED_REQUEST_WITHHELD: AiWithheldField = {
  field: 'converted_request',
  reason: 'This task was converted into a request this person cannot read (converted_request_hidden: true). '
    + 'Say that the task is converted into a request, give neither the reference nor the name of that request, '
    + 'and never say that the task is not converted.',
};

/** The tasks of a project, for a person who does not read the tasks (project context). */
export const AI_RECORD_TASKS_WITHHELD: AiWithheldField = {
  field: 'project_tasks',
  reason: 'This person does not read tasks (Tasks, reader level): the tasks of this project and the count of each phase are withheld, which does not mean there are none.',
};

/** Two lists of withheld or partial fields as one, each field once. */
export function mergeFieldNotes(...lists: Array<AiWithheldField[] | undefined>): AiWithheldField[] | undefined {
  const byField = new Map<string, AiWithheldField>();
  for (const list of lists) for (const entry of list ?? []) if (!byField.has(entry.field)) byField.set(entry.field, entry);
  return byField.size ? Array.from(byField.values()) : undefined;
}
