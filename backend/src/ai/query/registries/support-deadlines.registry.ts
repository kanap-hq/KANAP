import { DEFAULT_HORIZON, HORIZONS } from '../../../technologies/reports/end-of-support.service';
import { ACTION_STATES } from '../../../technologies/reports/deadline-actions';
import { ACTIONS_UNREAD_NOTE, APPLICATIONS_UNREAD_NOTE } from '../ai-support.query';
import { AiEntityFilterRegistry } from '../ai-filter.types';

/**
 * The "Deadlines" list of the End of support report (lot 2 of Plaid L5), read through
 * `EndOfSupportService.deadlines` (`technologies/reports/end-of-support.service.ts`) as the
 * report's Deadlines tab shows it: one row per deadline inside `horizon_months`, the four types of
 * the screen (technology, operating_system, application, hardware) and the report's state. The
 * caller needs the report's `infrastructure` right; the application rows follow the caller's
 * application read scope, exactly as the service filters them. The service returns a complete,
 * small list: the list is filtered, grouped, sorted and paged in memory
 * (`technologies/reports/end-of-support-rows.ts`), never by a second SQL formula. The `aggregate` block is
 * descriptive: `aggregate_entities` groups the same rows in memory and never reads its empty base
 * table.
 *
 * A row names its subject by `subject` (business reference where the record has one, its name
 * otherwise), never by an identifier. There is no record detail: read the subject's own family
 * with its reference.
 */
export const supportDeadlinesRegistry: AiEntityFilterRegistry = {
  entityType: 'support_deadlines',
  fields: {
    subject_type: {
      ai: 'subject_type',
      grid: 'subject_type',
      type: 'set',
      description: `Type of the subject, as the screen names them: technology (a technology version), operating_system (an operating system version), application (an application date), hardware (a physical asset end of life or support contract). Grouping counts the deadlines of each type. ${APPLICATIONS_UNREAD_NOTE}`,
      values: ['technology', 'operating_system', 'application', 'hardware'],
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    subject: {
      ai: 'subject',
      grid: 'subject',
      type: 'text',
      description: 'Business reference of the subject (APP-n, AST-n, TEC-n), or its name when it has none. A reference compares exactly; any other value matches the name.',
      sortable: true,
      groupable: false,
    },
    subject_name: {
      ai: 'subject_name',
      grid: 'subject_name',
      type: 'text',
      description: 'Name of the subject: the technology version\'s technology, the application or the asset.',
      sortable: true,
      groupable: false,
    },
    version: {
      ai: 'version',
      grid: 'version',
      type: 'text',
      description: 'The technology or operating system version concerned. Null for an application or a piece of hardware.',
      sortable: true,
      groupable: false,
    },
    date: {
      ai: 'date',
      grid: 'date',
      type: 'date',
      description: 'The end date the report shows: the next end of support, or the one that passed. While a version is in extended support, this is the end of standard support, already passed: to say when support really stops, read `extended_support_end`. For hardware, the end of life or the end of the support contract. YYYY-MM-DD.',
      sortable: true,
      groupable: false,
      aggregable: true,
    },
    state: {
      ai: 'state',
      grid: 'state',
      type: 'set',
      description: 'State on that date, as the report states it: out_of_support (the date passed), extended_support (past the standard end, within extended support), upcoming (the date is to come).',
      values: ['out_of_support', 'extended_support', 'upcoming'],
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    end_of_support_year: {
      ai: 'end_of_support_year',
      grid: 'end_of_support_year',
      type: 'set',
      description: 'Year (YYYY) of `date`. Grouping answers "which deadlines fall in a year"; filters take the year as a four-digit string. While a version is in extended support, this is the year of the end of standard support: for the year support really stops, read `extended_support_end`. `end_of_support_year` of technology_versions differs there: it keeps the year of the extended end.',
      acceptedValueKind: 'year, as YYYY',
      examples: ['2027'],
      sortable: false,
      groupable: true,
    },
    horizon_months: {
      ai: 'horizon_months',
      grid: 'horizon_months',
      type: 'set',
      description: `The horizon of the report, as the screen's selector: 6, 12, 24 or 36 months. ${DEFAULT_HORIZON} by default. One value: several horizons cannot be read as one list and are refused.`,
      values: HORIZONS.map((months) => String(months)),
      discoverable: true,
      sortable: false,
      groupable: false,
    },
    // The row's metadata, readable and filterable: an empty count means the caller does not read
    // the family (applications), never that the record has none.
    server_count: {
      ai: 'server_count',
      grid: 'server_count',
      type: 'number',
      description: 'Number of servers the deadline reaches (in service, clusters excluded), as the report counts them.',
      sortable: true,
      groupable: false,
    },
    servers: {
      ai: 'servers',
      grid: 'servers',
      type: 'text',
      description: 'Names of the servers the deadline reaches, at most ten then "and N other servers". Null when none.',
      sortable: false,
      groupable: false,
    },
    application_count: {
      ai: 'application_count',
      grid: 'application_count',
      type: 'number',
      description: 'Number of applications the deadline reaches. Null when the caller does not read applications, which is not "none".',
      sortable: true,
      groupable: false,
    },
    applications: {
      ai: 'applications',
      grid: 'applications',
      type: 'text',
      description: 'Names of the applications the deadline reaches, at most ten then "and N other applications". Null when the caller does not read applications, which is not "none".',
      sortable: false,
      groupable: false,
    },
    milestone: {
      ai: 'milestone',
      grid: 'milestone',
      type: 'set',
      description: 'For hardware, the date that matters: end_of_life (the asset end of life) or support_contract (the end of its support contract). Null for every other type.',
      values: ['end_of_life', 'support_contract'],
      discoverable: true,
      sortable: true,
      groupable: false,
    },
    standard_support_end: {
      ai: 'standard_support_end',
      grid: 'standard_support_end',
      type: 'date',
      description: 'End of standard support of the technology version, or the application date for an application. YYYY-MM-DD; null when none is recorded.',
      sortable: true,
      groupable: false,
      blankable: true,
    },
    extended_support_end: {
      ai: 'extended_support_end',
      grid: 'extended_support_end',
      type: 'date',
      description: 'End of extended support of the technology version. YYYY-MM-DD; null when none is recorded.',
      sortable: true,
      groupable: false,
      blankable: true,
    },
    action_state: {
      ai: 'action_state',
      grid: 'action_state',
      type: 'set',
      description: 'What deals with this deadline, from the open projects, requests and tasks a person attached to it: none (nothing open), requested (a request, not converted into a project yet), late (one of them ends after support does; while a version is in extended support, after `extended_support_end`, not after `date`, which is then the end of standard support; never once support has stopped), planned (a project or a task, in time as far as its dates say), hidden (only what you may not read). What is merely linked to the subject does not count: see `other_actions`. '
        + ACTIONS_UNREAD_NOTE,
      values: [...ACTION_STATES],
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    actions: {
      ai: 'actions',
      grid: 'actions',
      type: 'text',
      description: 'The open projects, requests and tasks that deal with the deadline, at most ten, the first to end first: `type`, `reference`, `name`, `status`, `end` (planned end of a project, target delivery date of a request, due date of a task), and for a technology or an operating system `server_count`, how many of the servers of the deadline it is linked to. A task converted into a request, or a request converted into projects, is replaced here by what it became, with nothing to attach again: `from_type` and `from_reference` then name the one attached (reference null: you may not read it). Filtering: a reference (PRJ-n, REQ-n, T-n) compares exactly, any other value matches the name. Null when there is none, when you may not read them (`hidden_action_count`), or with `action_count` null: the last two are not "none".',
      sortable: false,
      groupable: false,
    },
    action_count: {
      ai: 'action_count',
      grid: 'action_count',
      type: 'number',
      description: 'Number of `actions`. Null when you read no family of them whole, which is not "none".',
      sortable: true,
      groupable: false,
    },
    action_end: {
      ai: 'action_end',
      grid: 'action_end',
      type: 'date',
      description: 'The last end of `actions`: the work is planned to be over then. YYYY-MM-DD. Null when none of them has a date, or with `action_count` null, which is not "none".',
      sortable: true,
      groupable: false,
      blankable: true,
    },
    hidden_action_count: {
      ai: 'hidden_action_count',
      grid: 'hidden_action_count',
      type: 'number',
      description: 'Number of attached projects, requests and tasks you may not read: they are not in `actions` nor in `action_count`. Above 0, say that something you cannot read is attached, never "none". Null when you read no family of them whole.',
      sortable: true,
      groupable: false,
    },
    other_actions: {
      ai: 'other_actions',
      grid: 'other_actions',
      type: 'text',
      description: 'References and names of the other open projects and requests: linked to the subject, or for a technology or an operating system to the servers it reaches, and not attached to this deadline. They do not count in `action_state`, and nothing recorded says that they deal with the deadline: say so, never present one as its project or its request. At most ten then "and N other actions". Filtering: a reference (PRJ-n, REQ-n) compares exactly, any other value matches the name. Null when there is none, or with `action_count` null, which is not "none".',
      sortable: false,
      groupable: false,
    },
    uncovered_server_count: {
      ai: 'uncovered_server_count',
      grid: 'uncovered_server_count',
      type: 'number',
      description: 'For a technology or an operating system, how many of its servers no attached project, request or task is linked to: nothing says that they are dealt with. All of them when nothing is attached. Null for an application or a piece of hardware, when you read no family of actions whole, or when it cannot be known: never "none".',
      sortable: true,
      groupable: false,
    },
    uncovered_servers: {
      ai: 'uncovered_servers',
      grid: 'uncovered_servers',
      type: 'text',
      description: 'Names of the servers `uncovered_server_count` counts, at most ten then "and N other servers". To cover one, link it to an attached project, request or task.',
      sortable: false,
      groupable: false,
    },
  },
  sortFields: {
    subject_type: 'subject_type',
    subject: 'subject',
    subject_name: 'subject_name',
    version: 'version',
    date: 'date',
    state: 'state',
    server_count: 'server_count',
    application_count: 'application_count',
    milestone: 'milestone',
    standard_support_end: 'standard_support_end',
    extended_support_end: 'extended_support_end',
    action_state: 'action_state',
    action_count: 'action_count',
    hidden_action_count: 'hidden_action_count',
    uncovered_server_count: 'uncovered_server_count',
    action_end: 'action_end',
  },
  defaultSort: {
    field: 'date',
    direction: 'asc',
  },
  aggregate: {
    baseTable: '',
    alias: 'd',
    groupFields: {
      subject_type: { expression: 'subject_type' },
      state: { expression: 'state' },
      end_of_support_year: { expression: 'end_of_support_year' },
      action_state: { expression: 'action_state' },
    },
    metricFields: {
      date: { expression: 'date', type: 'date' },
    },
  },
};
