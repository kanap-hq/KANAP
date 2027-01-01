import { DASH } from '../workspace/relations/helpers';
import { formatAmount } from '../../i18n/formatters';
import type { Translate } from '../../lib/audit/auditLogLabels';
import { auditFieldLabel, formatAuditValue, isFlag, isPlainObject, sortByFieldLabel, type AuditValueContext } from '../../lib/audit/auditLogValues';
import type { TFunction } from 'i18next';
import { roleLabel } from '../../utils/roleLabel';
import { RESOURCE_LABELS, moduleRightLabel, rightLevelLabel } from '../../utils/permissionLabels';
import { accessLevelLabel, accessNodeReference, type DataAccessLevel } from '../dataAccess/dataAccess';

/**
 * The words of a record history entry: who wrote it, what it was, and what changed, from the
 * generic answer of `GET /records/:table/:id/history`. Pure helpers, tested alone; the component
 * (`RecordHistory.tsx`) only draws the lines they return.
 *
 * The service resolves every reference before it answers: a field value is a scalar, a visible
 * reference (`{ kind, id, label, reference }`) or a hidden one (`{ hidden, kind }`). No id is ever
 * shown here: a hidden or nameless reference reads as a record of its kind ("a contract"), and an
 * unknown object stays out instead of becoming JSON.
 */

import type { RecordHistoryActor } from './recordHistoryActor';
import { deploymentLabelFull } from '../../utils/deploymentLabel';
import { environmentLabel } from '../../utils/applicationEnvironments';
import { legTypeLabel } from '../../utils/interfaceLegType';

export type { RecordHistoryActor, RecordHistoryActorKind } from './recordHistoryActor';
export type RecordHistoryReference = {
  kind: string;
  id: string;
  label: string | null;
  reference?: string | null;
  /** The code of a value KANAP ships, while the tenant keeps its name (a contract type). */
  code?: string;
  /** What a leg of an interface links, source first. */
  ends?: Array<RecordHistoryReference | RecordHistoryHiddenReference>;
  /** The type of a leg that names one application or none (extract, transform, load). */
  leg?: string;
};
export type RecordHistoryHiddenReference = { hidden: true; kind: string; /** The row no longer exists (not merely withheld). */ deleted?: boolean };
export type RecordHistoryChange = {
  field: string;
  before?: unknown;
  after?: unknown;
  event?: 'added' | 'removed';
  year?: number;
  column?: string;
  sourceYear?: number;
  sourceColumn?: string;
  overwrite?: boolean;
  percentageIncrease?: string;
  monthlyOnly?: boolean;
  months?: string[];
  wholeYear?: boolean;
  /** The dimension a value belongs to: its name, or a deleted dimension. */
  dimension?: string | RecordHistoryHiddenReference | null;
  changed?: boolean;
  /** A fixed word standing for the change of a hidden value (a document body): `contentChanged`. */
  text?: string;
  /** The covered member whose rate row a `covered_rate` change names. */
  member?: unknown;
  /** The costed line a change names: its description (absent when it has none) and its place, from 1. */
  line?: string;
  lineNumber?: number;
  /** The working-day calendar whose days of the year changed (`calendar_days`). */
  calendar?: string | null;
  /** The module right of a role a change names (`permission`), as the roles screen keys it. */
  resource?: string;
  /** The data access node of a person a change names (`data_access_node`), and its level. */
  node?: RecordHistoryAccessNode;
  access?: string;
  /** The other end of a technology link whose exact number changed (`installed_version`). */
  on?: RecordHistoryReference | RecordHistoryHiddenReference | null;
  /** The inventory that filled that number on a link it did not write. */
  filled_by?: string;
  /** The record a task added here came from, or the one a task removed from here went to. */
  movedFrom?: RecordHistoryReference | RecordHistoryHiddenReference;
  movedTo?: RecordHistoryReference | RecordHistoryHiddenReference;
};
export type RecordHistoryAccessNode = { type: 'all' | 'company' | 'cost_center'; name: string | null; code?: string | null };
export type RecordHistorySubject = {
  kind: 'record' | 'version' | 'amounts' | 'allocations' | 'round_input' | 'link' | 'attachment'
    | 'contact' | 'application' | 'technology' | 'asset' | 'contract' | 'project' | 'request' | 'task' | 'metrics' | 'value'
    | 'relation' | 'member' | 'hardware' | 'support' | 'technology_version' | 'owner' | 'vulnerability'
    | 'supplier' | 'budget_line'
    | 'sub_item' | 'leg' | 'set' | 'binding' | 'person' | 'compliance_item' | 'instance' | 'assignment' | 'business_process'
    | 'phase' | 'milestone' | 'time_entry' | 'team' | 'dependency' | 'document' | 'cost_rate' | 'cost_share' | 'cost_item'
    | 'cost_baseline' | 'interface_instance' | 'interface_job' | 'end_of_support_action' | 'container';
  label?: string | null;
  /** A deployment (or a server of it) whose environment holds several, or which has a name: the rest of its label beside the environment in `label`. */
  deployment?: { name: string | null; companies: Array<{ id: string; name: string }> | null; shared: boolean; application?: string | null };
  /** A binding: each side's application and deployment (null: gone since). */
  bindingDeployments?: { source: BindingSide | RecordHistoryHiddenReference | null; target: BindingSide | RecordHistoryHiddenReference | null };
  /** A binding on a route with several legs: its leg type (`extract`, `transform`, `load`). */
  leg?: string;
  /** An interface instance's attachment environment (its name, when it has one, in `label`). */
  environment?: string;
  /** The name of the interface instance a binding belongs to. */
  instance?: string;
  /** What carries a network link of an interface; absent from a web link. */
  carrier?: 'binding';
};
export type RecordHistoryItem = {
  id: string;
  at: string;
  action: string;
  actor: RecordHistoryActor;
  subject: RecordHistorySubject;
  changes: RecordHistoryChange[];
  /** An operation that changed several interfaces at once: how many others the reader may read. */
  scope?: { interfaces: number };
};
export type RecordHistoryPage = { items: RecordHistoryItem[]; nextCursor: string | null };

export type HistoryTextContext = {
  t: Translate;
  locale: string;
  /** The audited table, for the enumerations that follow it. */
  table?: string;
  /** The tenant's labels of the IT catalog codes (`AuditValueContext.catalogLabel`). */
  catalogLabel?: AuditValueContext['catalogLabel'];
};

/** One drawn line: a full sentence, or a label and its value(s). */
export type HistoryLine = {
  label?: string;
  text?: string;
  before?: string;
  after?: string;
  /** Parenthesised details after the values ("copied from 2025"). */
  suffix?: string[];
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The budget columns, named as the Budget tab names them (`ops:operations.budgetColumns.*`). */
const MEASURE_LABEL_KEYS: Readonly<Record<string, string>> = {
  planned: 'ops:operations.budgetColumns.budget',
  committed: 'ops:operations.budgetColumns.revision',
  forecast: 'ops:operations.budgetColumns.forecast',
  actual: 'ops:operations.budgetColumns.followUp',
  expected_landing: 'ops:operations.budgetColumns.landing',
};

/** Child fields the service writes as an added or removed reference. */
const EVENT_KINDS = new Set([
  'link', 'attachment', 'contact', 'application', 'technology', 'asset', 'contract', 'project', 'request', 'task', 'line', 'value',
  'supplier', 'budget_line', 'relation_contains', 'relation_depends_on', 'member', 'owner_it', 'owner_business', 'operating_system',
  'sub_item', 'container', 'person', 'owner', 'company', 'dependency', 'country', 'key_identifier', 'interface_leg',
  'mapping_set', 'mapping_group', 'mapping_rule', 'middleware', 'renewal_task', 'instance', 'assignment', 'department', 'suite', 'business_process',
  'task_owner', 'task_viewer', 'phase', 'milestone', 'time_entry', 'it_team', 'business_team',
  'role', 'permission', 'data_access_node', 'covered_member', 'job_message',
]);

/**
 * The integrated document slots of a project or a request, named as their screen names them
 * (`portfolio:activity.history.fields.*`).
 */
const DOCUMENT_SLOT_LABEL_KEYS: Readonly<Record<string, string>> = {
  purpose: 'portfolio:activity.history.fields.purpose',
  risks_mitigations: 'portfolio:activity.history.fields.risks',
};

/** A contract's renewal decision, named by the label of its button on the contract screen. */
const RENEWAL_DECISION_KEYS: Readonly<Record<string, string>> = {
  renew: 'ops:contracts.renewal.renew',
  renegotiate: 'ops:contracts.renewal.renegotiate',
  terminate: 'ops:contracts.renewal.terminate',
  end: 'ops:contracts.renewal.letEnd',
};

/** The noun a nameless record reads as, by the kind the service gives it. */
const UNNAMED_KINDS = [
  'record', 'version', 'amounts', 'allocations', 'round_input', 'link', 'attachment', 'contact',
  'application', 'technology', 'asset', 'task', 'user', 'company', 'supplier', 'account',
  'chart_of_accounts', 'project', 'request', 'contract', 'cost_center', 'budget_line',
  'location', 'sub_location', 'connection', 'interface', 'incident', 'department', 'business_process', 'calendar',
  'analytics_axis', 'analytics_category', 'contributor', 'line',
  'document', 'document_folder', 'document_library', 'document_type',
  'relation', 'member', 'hardware', 'support', 'technology_version', 'owner', 'vulnerability',
  'sub_item', 'container', 'leg', 'set', 'binding', 'person', 'instance', 'assignment',
  'phase', 'milestone', 'time_entry', 'team', 'dependency', 'criterion_value', 'role',
  'deployment',
] as const;

export function isHiddenReference(value: unknown): value is RecordHistoryHiddenReference {
  return isPlainObject(value) && value.hidden === true && typeof value.kind === 'string';
}

export function isReference(value: unknown): value is RecordHistoryReference {
  return isPlainObject(value)
    && typeof value.kind === 'string'
    && typeof value.id === 'string'
    && !isHiddenReference(value);
}

/** The noun of a kind without a name ("a contract", "an application"), or a record's noun. */
export function unnamedRecord(kind: string | null | undefined, t: Translate): string {
  const key = `auditLogs.history.unnamed.${kind || 'record'}`;
  const value = t(key, { defaultValue: '' });
  if (value && value !== key) return value;
  return t('auditLogs.history.unnamed.record');
}

/** A reference whose row no longer exists: "a deleted asset", never the "an asset" of a withheld one. */
export function deletedRecord(kind: string | null | undefined, t: Translate): string {
  const key = `auditLogs.history.deleted.${kind || 'record'}`;
  const value = t(key, { defaultValue: '' });
  if (value && value !== key) return value;
  return t('auditLogs.history.deleted.record');
}

/** The words of the values KANAP ships, by the kind of the reference that names them by code, as their screens name them. */
const SHIPPED_VALUE_KEYS: Readonly<Record<string, string>> = {
  portfolio_employment_type: 'common:employmentTypes',
};

/** A shipped value's name in the reader's language, while the tenant keeps it; else its stored name. */
function shippedLabel(reference: RecordHistoryReference, t: Translate): string | null {
  const keys = reference.code ? SHIPPED_VALUE_KEYS[reference.kind] : undefined;
  if (!keys) return reference.label;
  const key = `${keys}.${reference.code}`;
  const value = t(key, { defaultValue: '' });
  return value && value !== key ? value : reference.label;
}

function referenceText(reference: RecordHistoryReference, t: Translate, table?: string): string {
  if (reference.leg) {
    const { leg, ...rest } = reference;
    return `${legTypeLabel(asTFunction(t), leg)} · ${referenceText(rest, t, table)}`;
  }
  if (reference.ends?.length) return reference.ends.map((end) => namedValue(end, 'application', t)).join(' → ');
  // A connection's path segment is a hop on its screen ("Hop 2"); an interface's is a flow.
  if (reference.kind === 'leg' && reference.label) {
    return table === 'connections'
      ? t('auditLogs.history.hop', { index: reference.label })
      : t('auditLogs.history.segment', { index: reference.label });
  }
  const label = shippedLabel(reference, t);
  if (label && reference.reference) return `${label} (${reference.reference})`;
  if (label) return label;
  if (reference.reference) return reference.reference;
  return unnamedRecord(reference.kind, t);
}

/** A value in words: a resolved reference, a hidden record, or the scalar formatter's text. */
export function historyValueText(value: unknown, field: string, context: HistoryTextContext): string {
  if (isHiddenReference(value)) return value.deleted ? deletedRecord(value.kind, context.t) : unnamedRecord(value.kind, context.t);
  if (isReference(value)) return referenceText(value, context.t, context.table);
  if (typeof value === 'string' && UUID_PATTERN.test(value.trim())) return unnamedRecord('record', context.t);
  // A time entry counts hours: the number alone would not say so.
  if (field === 'hours' && value !== null && value !== '' && Number.isFinite(Number(value))) {
    return context.t('auditLogs.history.hours', { hours: decimalText(value, context.locale) });
  }
  // A list of records reads by their names; a flow by the application it leaves from, as its line has arrows of its own.
  if (Array.isArray(value) && value.length && value.every((item) => isReference(item) || isHiddenReference(item))) {
    const names = value.map((item) => historyValueText(isReference(item) && item.ends?.length ? item.ends[0] : item, field, context));
    return [...new Set(names)].join(', ');
  }
  // A structured value has no readable form here: never draw JSON.
  if (Array.isArray(value) && value.some((item) => item !== null && typeof item === 'object')) return DASH;
  if (isPlainObject(value)) return DASH;
  return formatAuditValue(value, field, {
    locale: context.locale, t: context.t, table: context.table, catalogLabel: context.catalogLabel,
  }).text;
}

function namedValue(value: unknown, kind: string, t: Translate): string {
  if (isReference(value)) return referenceText(value, t);
  if (isHiddenReference(value)) return value.deleted ? deletedRecord(value.kind, t) : unnamedRecord(value.kind, t);
  // A child write may carry its own readable label, with no record reference (the assistant's
  // whole-set replacement of a line's web links).
  if (typeof value === 'string' && value.trim()) return value.trim();
  return unnamedRecord(kind, t);
}

type BindingSide = { environment: string; name: string | null; companies: Array<{ id: string; name: string }> | null; shared: boolean; application?: string | null };

/** A deployment as the binding screens name it ("Prod · Takeover"), its application first when given, or one gone or withheld. */
function deploymentText(pieces: BindingSide | RecordHistoryHiddenReference | null, t: Translate, fallback?: string): string {
  if (isHiddenReference(pieces)) return pieces.deleted ? deletedRecord('deployment', t) : unnamedRecord('deployment', t);
  if (!pieces) return fallback ?? unnamedRecord('deployment', t);
  return [pieces.application, deploymentLabelFull(t, { ...pieces, alone: false }, environmentText(pieces.environment, t))].filter(Boolean).join(' · ');
}

/**
 * A binding by its two ends ("Shop · Prod → ERP · Prod"), else by its environment ("Prod"); its leg
 * and its instance's name in front when it has them ("Extract · North · Shop · Prod → Hub · Prod").
 */
function bindingText(subject: RecordHistorySubject, t: Translate): string | null {
  if (!subject.label) return null;
  const environment = environmentText(subject.label, t);
  const sides = subject.bindingDeployments;
  const text = sides ? `${deploymentText(sides.source, t, environment)} → ${deploymentText(sides.target, t, environment)}` : environment;
  return [subject.leg ? legTypeLabel(asTFunction(t), subject.leg) : null, subject.instance, text].filter(Boolean).join(' · ');
}

/** An application deployment's environment, as the IT screens name it (`it:enums.environment`). */
function environmentText(code: string, t: Translate): string {
  return environmentLabel((key) => t(`it:${key}`), code) || code;
}

function measureLabel(measure: string | null | undefined, t: Translate): string | null {
  const key = measure ? MEASURE_LABEL_KEYS[measure] : null;
  if (!key) return null;
  const value = t(key, { defaultValue: '' });
  return value && value !== key ? value : null;
}

function columnText(measure: string | null | undefined, t: Translate): string {
  return measureLabel(measure, t) ?? measure ?? '';
}

export { historyActionText, historyActorText } from './recordHistoryActor';

/** The subject named beside the entry's date and author, for the children whose lines do not name it. */
export function historySubjectText(subject: RecordHistorySubject, t: Translate, table?: string): string | null {
  if (subject.kind === 'version') {
    return subject.label
      ? t('auditLogs.history.version', { year: subject.label })
      : t('auditLogs.history.versionNoName');
  }
  if (subject.kind === 'round_input') {
    return subject.label
      ? t('auditLogs.history.roundInput', { column: columnText(subject.label, t) })
      : t('auditLogs.history.roundInputNoColumn');
  }
  if (subject.kind === 'allocations') {
    return subject.label
      ? t('auditLogs.history.allocation', { name: subject.label })
      : t('auditLogs.history.allocationNoName');
  }
  if (subject.kind === 'metrics') {
    return subject.label
      ? t('auditLogs.history.metricsYear', { year: subject.label })
      : t('auditLogs.history.metricsNoYear');
  }
  if (subject.kind === 'value') {
    return subject.label ? t('auditLogs.history.value', { name: subject.label }) : null;
  }
  if (subject.kind === 'technology_version') {
    return subject.label
      ? t('auditLogs.history.technologyVersion', { name: subject.label })
      : t('auditLogs.history.versionNoName');
  }
  if (subject.kind === 'hardware') return t('auditLogs.history.hardware');
  if (subject.kind === 'time_entry') return t('auditLogs.history.timeEntry');
  // A contributor's own daily rate (read with the portfolio costs right only).
  if (subject.kind === 'cost_rate') return t('auditLogs.history.costRate');
  // The share of a budget line in a project's or a request's costs, by its line ("BL-3: Workday").
  if (subject.kind === 'cost_share') return subject.label ? t('auditLogs.history.costShare', { name: subject.label }) : null;
  if (subject.kind === 'cost_item') {
    return subject.label ? t('auditLogs.history.costItem', { name: subject.label }) : t('auditLogs.history.costItemNoName');
  }
  // A photo of a project's costs: its budget.
  if (subject.kind === 'cost_baseline') return t('auditLogs.history.costBaseline');
  // A project, a request or a task attached to a deadline of the End of support report: the version, or the date of the hardware.
  if (subject.kind === 'end_of_support_action') {
    if (!subject.label) return t('auditLogs.history.endOfSupport');
    const milestone = subject.label === 'end_of_life' || subject.label === 'support_contract';
    return t('auditLogs.history.endOfSupportNamed', { name: milestone ? t(`it:pages.endOfSupport.milestones.${subject.label}`) : subject.label });
  }
  if (subject.kind === 'support') return t('auditLogs.history.support');
  if (subject.kind === 'vulnerability') {
    return subject.label
      ? t('auditLogs.history.vulnerability', { cve: subject.label })
      : t('auditLogs.history.vulnerabilityNoName');
  }
  if (subject.kind === 'sub_item') {
    return subject.label ? t('auditLogs.history.subItem', { name: subject.label }) : null;
  }
  if (subject.kind === 'container') return subject.label ? t('auditLogs.history.container', { name: subject.label }) : null;
  if (subject.kind === 'leg' || subject.kind === 'set') {
    if (!subject.label) return null;
    return table === 'connections'
      ? t('auditLogs.history.hop', { index: subject.label })
      : t('auditLogs.history.segment', { index: subject.label });
  }
  if (subject.kind === 'binding' || (subject.kind === 'link' && subject.carrier === 'binding')) {
    const environment = bindingText(subject, t);
    return environment ? t('auditLogs.history.binding', { environment }) : null;
  }
  // A web link of an interface changed: the link, by the words of the other records' links.
  if (subject.kind === 'link' && !subject.carrier && table === 'interfaces' && subject.label) return t('auditLogs.history.linkChanged', { name: subject.label });
  // An interface instance: its name and attachment, or its attachment alone.
  if (subject.kind === 'interface_instance') {
    const environment = subject.environment ? environmentText(subject.environment, t) : null;
    const name = [subject.label, environment].filter(Boolean).join(' · ');
    return name ? t('auditLogs.history.interfaceInstance', { name }) : null;
  }
  if (subject.kind === 'interface_job') return subject.label ? t('auditLogs.history.interfaceJob', { name: subject.label }) : null;
  if (subject.kind === 'person') {
    return subject.label || null;
  }
  if (subject.kind === 'compliance_item') {
    // The requirement, named as the contract's Compliance tab names it.
    if (!subject.label) return null;
    const key = `ops:contracts.compliance.requirements.${subject.label}`;
    const label = t(key, { defaultValue: '' });
    return label && label !== key ? label : null;
  }
  // A phase or a milestone is titled by its name.
  if (subject.kind === 'phase' || subject.kind === 'milestone') {
    return subject.label || null;
  }
  // A deployment, and a server of a deployment, are titled by the deployment's environment.
  if (subject.kind === 'instance' || subject.kind === 'assignment') {
    if (!subject.label) return null;
    const environment = environmentText(subject.label, t);
    // Several deployments in the environment: the deployment by its whole label.
    if (subject.deployment) {
      return t('auditLogs.history.deployment', { deployment: deploymentLabelFull(t, { environment: subject.label, ...subject.deployment, alone: false }, environment) });
    }
    return t('auditLogs.history.instance', { environment });
  }
  return null;
}

/**
 * The title line of a technical child's creation or deletion: its name and the event, with no
 * field list and no technical action ("Budget 2026 added", "Budget entry added").
 * A child update keeps its title in the header and its fields below, so it returns null here.
 */
export function historyChildTitle(item: RecordHistoryItem, t: Translate, table?: string): string | null {
  if (item.subject.kind === 'record') return null;
  if (item.action !== 'create' && item.action !== 'delete') return null;
  // A hardware or support sheet and a time entry have their own words (gender in French).
  if (item.subject.kind === 'hardware' || item.subject.kind === 'support' || item.subject.kind === 'time_entry') {
    const kind = item.subject.kind === 'time_entry' ? 'timeEntry' : item.subject.kind;
    return t(item.action === 'create' ? `auditLogs.history.${kind}Created` : `auditLogs.history.${kind}Deleted`);
  }
  // An entered cost lists its fields at its creation as at its deletion: the title tells them apart
  // (its own words, the gender of the noun differing by language).
  if (item.subject.kind === 'cost_item') {
    const title = historySubjectText(item.subject, t, table);
    return t(item.action === 'create' ? 'auditLogs.history.costItemCreated' : 'auditLogs.history.costItemDeleted', { title });
  }
  // A photo of the budget is titled by its kind: at the first move to In progress, frozen by hand,
  // frozen again; its total follows.
  if (item.subject.kind === 'cost_baseline') {
    const kind = (item.changes ?? []).find((change) => change.field === 'cost_baseline_kind')?.after;
    const generic = t('auditLogs.history.costBaseline');
    return typeof kind === 'string' ? t(`auditLogs.history.costBaselineKinds.${kind}`, { defaultValue: generic }) : generic;
  }
  // An interface instance's creation lists its companies under its title.
  if (item.subject.kind === 'interface_instance') {
    const title = historySubjectText(item.subject, t, table);
    return title ? t(item.action === 'create' ? 'auditLogs.history.childCreated' : 'auditLogs.history.childDeleted', { title }) : null;
  }
  if ((item.changes ?? []).length > 0) return null;
  if (item.subject.kind === 'interface_job' && item.subject.label) {
    return t(item.action === 'create' ? 'auditLogs.history.interfaceJobCreated' : 'auditLogs.history.interfaceJobDeleted', { name: item.subject.label });
  }
  // A segment and a binding name their own gender in each language: the generic "{{title}} added"
  // would read "Segment 2 ajoutée" in French.
  if (item.subject.kind === 'leg' && item.subject.label) {
    if (table === 'connections') {
      return t(item.action === 'create' ? 'auditLogs.history.hopCreated' : 'auditLogs.history.hopDeleted', {
        index: item.subject.label,
      });
    }
    return t(item.action === 'create' ? 'auditLogs.history.legCreated' : 'auditLogs.history.legDeleted', {
      index: item.subject.label,
    });
  }
  if (item.subject.kind === 'binding' && item.subject.label) {
    return t(item.action === 'create' ? 'auditLogs.history.bindingCreated' : 'auditLogs.history.bindingDeleted', {
      environment: bindingText(item.subject, t),
    });
  }
  // A budget year is masculine in French and Spanish: "{{title}} added" would read "Budget 2027 ajoutée".
  if (item.subject.kind === 'version' && item.subject.label) {
    return t(item.action === 'create' ? 'auditLogs.history.versionCreated' : 'auditLogs.history.versionDeleted', {
      year: item.subject.label,
    });
  }
  const title = historySubjectText(item.subject, t, table);
  if (!title) return null;
  return t(item.action === 'create' ? 'auditLogs.history.childCreated' : 'auditLogs.history.childDeleted', { title });
}

function countText(value: unknown): string {
  if (value === null || value === undefined) return DASH;
  const number = Number(value);
  return Number.isFinite(number) ? String(number) : String(value);
}

type MonthPart = { year: number; month: number; index: number };

function parseMonth(month: string): MonthPart | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return null;
  return { year, month: monthNumber, index: year * 12 + (monthNumber - 1) };
}

function longMonth(part: MonthPart, locale: string, withYear = false): string {
  return new Intl.DateTimeFormat(locale, { month: 'long', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' })
    .format(new Date(Date.UTC(part.year, part.month - 1, 1)));
}

function monthRunText(from: MonthPart, to: MonthPart, locale: string, t: Translate): string {
  if (from.index === to.index) return longMonth(from, locale, true);
  const fromName = longMonth(from, locale);
  const toName = longMonth(to, locale);
  if (from.year !== to.year) {
    return t('auditLogs.history.monthRangeAcrossYears', {
      from: fromName,
      fromYear: from.year,
      to: toName,
      toYear: to.year,
    });
  }
  return t('auditLogs.history.monthRange', { from: fromName, to: toName, year: from.year });
}

/**
 * Consecutive months as one range ("January to December 2027", "March to May 2027").
 * A month on its own is named with its year ("January 2027").
 */
function formatMonths(months: string[], locale: string, t: Translate): string {
  const parsed: MonthPart[] = [];
  const raw: string[] = [];
  for (const month of months) {
    const part = parseMonth(month);
    if (part) parsed.push(part);
    else if (month.trim()) raw.push(month.trim());
  }
  parsed.sort((a, b) => a.index - b.index);
  const unique = parsed.filter((part, index) => index === 0 || part.index !== parsed[index - 1].index);
  const runs: string[] = [];
  let start = 0;
  for (let index = 1; index <= unique.length; index += 1) {
    const previous = unique[index - 1];
    const next = unique[index];
    if (next && next.index === previous.index + 1) continue;
    runs.push(monthRunText(unique[start], unique[index - 1], locale, t));
    start = index;
  }
  return [...runs, ...raw].join(', ');
}

/** The months a write changed, or the whole year, as the amount line's parenthesised detail: the amounts beside it are the totals of the year. */
function amountScope(change: RecordHistoryChange, context: HistoryTextContext): string | null {
  const months = (change.months ?? []).filter((month) => typeof month === 'string' && month.trim() !== '');
  if (months.length > 0) {
    return context.t('auditLogs.history.amountMonths', {
      count: months.length,
      months: formatMonths(months, context.locale, context.t),
    });
  }
  if (change.wholeYear) return context.t('auditLogs.history.amountWholeYear');
  return null;
}

function amountText(value: unknown, locale: string): string {
  if (value === null || value === undefined || value === '') return DASH;
  const number = Number(value);
  return Number.isFinite(number) ? formatAmount(number, locale) : String(value);
}

function has(object: RecordHistoryChange, key: 'before' | 'after'): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/** The helpers of the users and roles screens take i18next's `t`; the history's reads the same keys. */
const asTFunction = (t: Translate): TFunction => t as unknown as TFunction;

/**
 * A role a person holds, under the name stored then, or the role their record names (the main
 * role): a shipped role in the language on screen, a deleted one said so.
 */
function roleText(value: unknown, t: Translate): string {
  if (isHiddenReference(value)) return value.deleted ? deletedRecord('role', t) : unnamedRecord('role', t);
  const name = isReference(value) ? value.label : value;
  return typeof name === 'string' && name.trim() ? roleLabel({ name: name.trim() }, asTFunction(t)) : unnamedRecord('role', t);
}

/** A right of a role as the roles screen names it; one the screen does not show, in words. */
function rightText(resource: string | undefined, t: Translate): string {
  return resource && Object.prototype.hasOwnProperty.call(RESOURCE_LABELS, resource)
    ? moduleRightLabel(asTFunction(t), resource)
    : t('auditLogs.history.formerRight');
}

/** A level of a person's data access node ("Read", "Edit"), or the stored code. */
function accessText(value: unknown, t: Translate): string {
  if (value === 'read' || value === 'edit') return accessLevelLabel(value as DataAccessLevel, asTFunction(t));
  return typeof value === 'string' && value ? value : DASH;
}

/** A data access node as the data access dialog names it: "Everything", a company, "Infrastructure (INF)". */
function accessNodeText(node: RecordHistoryAccessNode | undefined, t: Translate): string {
  if (!node) return unnamedRecord('record', t);
  return accessNodeReference({ type: node.type, id: null, name: node.name, code: node.code ?? null, access: 'read' }, asTFunction(t))
    || unnamedRecord('record', t);
}

/** The label of an added or removed element of a person or a role, when it is not a plain name. */
function eventLabel(change: RecordHistoryChange, value: unknown, t: Translate): string | null {
  if (change.field === 'role') return roleText(value, t);
  if (change.field === 'permission') {
    const right = rightText(change.resource, t);
    return typeof value === 'string' && value ? `${right} (${rightLevelLabel(asTFunction(t), value, change.resource)})` : right;
  }
  if (change.field === 'data_access_node') {
    const node = accessNodeText(change.node, t);
    return change.access ? `${node} (${accessText(change.access, t)})` : node;
  }
  return null;
}

/** A deployment of a binding replaced by another, by their labels. */
function deploymentLine(change: RecordHistoryChange, t: Translate): HistoryLine {
  const side = change.field === 'source_deployment' ? 'sourceInstance' : 'targetInstance';
  return {
    label: t(`it:workspace.interface.bindings.${side}`),
    before: deploymentText((change.before ?? null) as BindingSide | RecordHistoryHiddenReference | null, t),
    after: deploymentText((change.after ?? null) as BindingSide | RecordHistoryHiddenReference | null, t),
  };
}

/** The deployment a job runs on, its application first ("Scheduler · Prod"). */
function runnerText(value: unknown, t: Translate): string {
  if (!value) return DASH;
  return deploymentText(value as BindingSide | RecordHistoryHiddenReference, t);
}

function eventLine(change: RecordHistoryChange, context: Pick<HistoryTextContext, 't' | 'locale'>): HistoryLine | null {
  const { t } = context;
  if (change.event !== 'added' && change.event !== 'removed') return null;
  if (!EVENT_KINDS.has(change.field)) return null;
  const value = change.event === 'added' ? change.after : change.before;
  // A deployment reads as its environment, named as the Deployments tab names it.
  const label = eventLabel(change, value, t) ?? (change.field === 'instance' && typeof value === 'string' && value.trim()
    ? environmentText(value.trim(), t)
    : change.field === 'country' && typeof value === 'string' && value.trim()
      ? formatAuditValue(value.trim(), 'country_iso', { locale: context.locale, t }).text
      : namedValue(value, change.field, t));
  // A task moved from or to another record names it: "Task removed: Audit (T-12), moved to Portal (PRJ-3)".
  const moved = change.event === 'added' ? change.movedFrom : change.movedTo;
  if (moved) {
    return { text: t(`auditLogs.history.taskMoved.${change.event === 'added' ? 'from' : 'to'}`, { label, record: namedValue(moved, 'record', t) }) };
  }
  return {
    text: t(`auditLogs.history.events.${change.field}.${change.event}`, { label }),
  };
}

/** A criterion of the scoring whose option changed: "Criterion Strategic fit: Low → High". */
function criterionLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine {
  const name = typeof change.dimension === 'string' ? change.dimension.trim() : '';
  return {
    label: name
      ? context.t('auditLogs.history.criterion', { name })
      : context.t('auditLogs.history.criterionNoName'),
    ...(has(change, 'before') ? { before: historyValueText(change.before, 'criterion', context) } : {}),
    ...(has(change, 'after') ? { after: historyValueText(change.after, 'criterion', context) } : {}),
  };
}

function percentText(value: unknown, locale: string): string {
  if (value === null || value === undefined || value === '') return DASH;
  const number = Number(value);
  if (!Number.isFinite(number)) return DASH;
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(number / 100);
}

/** A person's share of the IT or business effort: "IT effort share, Jane Doe: 40% → 60%". */
function effortAllocationLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine {
  const name = typeof change.dimension === 'string' && change.dimension.trim()
    ? change.dimension.trim()
    : unnamedRecord('user', context.t);
  const key = change.field === 'effort_allocation_business'
    ? 'auditLogs.history.effortAllocationBusiness'
    : 'auditLogs.history.effortAllocationIt';
  return {
    label: context.t(key, { name }),
    ...(has(change, 'before') ? { before: percentText(change.before, context.locale) } : {}),
    ...(has(change, 'after') ? { after: percentText(change.after, context.locale) } : {}),
  };
}

/** A link of a technology moved to another version, under the other end's name: "ubuntu-01: 22.04 → 22.04 LTS". */
function linkVersionLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine {
  const name = typeof change.dimension === 'string' && change.dimension.trim()
    ? change.dimension.trim()
    : isHiddenReference(change.dimension)
      ? (change.dimension.deleted ? deletedRecord : unnamedRecord)(change.dimension.kind, context.t)
      : unnamedRecord('record', context.t);
  return {
    label: name,
    ...(has(change, 'before') ? { before: historyValueText(change.before, 'version', context) } : {}),
    ...(has(change, 'after') ? { after: historyValueText(change.after, 'version', context) } : {}),
  };
}

/** A link whose address alone changed, under its label: "Link Specification changed: old → new". */
function linkChangedLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine {
  const name = typeof change.dimension === 'string' ? change.dimension.trim() : '';
  return {
    label: name
      ? context.t('auditLogs.history.linkChanged', { name })
      : context.t('auditLogs.history.linkChangedNoName'),
    ...(has(change, 'before') ? { before: historyValueText(change.before, 'url', context) } : {}),
    ...(has(change, 'after') ? { after: historyValueText(change.after, 'url', context) } : {}),
  };
}

/** An integrated document of the record edited: "Document modified: Purpose", never its content. */
function documentUpdatedLine(change: RecordHistoryChange, t: Translate): HistoryLine {
  const slot = typeof change.after === 'string' ? change.after : '';
  const key = DOCUMENT_SLOT_LABEL_KEYS[slot];
  const label = key ? t(key, { defaultValue: '' }) : '';
  if (!label || label === key) return { text: t('auditLogs.history.documentUpdatedNoName') };
  return { text: t('auditLogs.history.documentUpdated', { label }) };
}

function dimensionLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine {
  const name = typeof change.dimension === 'string' ? change.dimension.trim() : '';
  // A dimension deleted since reads as one ("A deleted analytics dimension"), as its values do.
  const deleted = isHiddenReference(change.dimension) && change.dimension.deleted
    ? deletedRecord(change.dimension.kind, context.t)
    : '';
  return {
    label: name
      ? context.t('auditLogs.history.dimension', { name })
      : deleted
        ? `${deleted.charAt(0).toLocaleUpperCase()}${deleted.slice(1)}`
        : context.t('auditLogs.history.dimensionNoName'),
    ...(has(change, 'before') ? { before: historyValueText(change.before, 'dimension', context) } : {}),
    ...(has(change, 'after') ? { after: historyValueText(change.after, 'dimension', context) } : {}),
  };
}

function amountLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine {
  const measure = change.column && MEASURE_LABEL_KEYS[change.column] ? change.column : change.field;
  const column = columnText(measure, context.t);
  const label = typeof change.year === 'number'
    ? context.t('auditLogs.history.amountYear', { year: change.year, column })
    : context.t('auditLogs.history.amount', { column });
  const scope = amountScope(change, context);
  if (change.monthlyOnly) {
    return { text: context.t('auditLogs.history.amountMonthly', { label }), ...(scope ? { suffix: [scope] } : {}) };
  }
  const suffix: string[] = [];
  if (scope) suffix.push(scope);
  if (change.sourceColumn || change.sourceYear) {
    const source = [columnText(change.sourceColumn, context.t), change.sourceYear]
      .filter((part) => part !== null && part !== undefined && part !== '')
      .join(' ');
    suffix.push(context.t('auditLogs.history.copiedFrom', { source }));
  }
  return {
    label,
    ...(has(change, 'before') ? { before: amountText(change.before, context.locale) } : {}),
    ...(has(change, 'after') ? { after: amountText(change.after, context.locale) } : {}),
    ...(suffix.length > 0 ? { suffix } : {}),
  };
}

function allocationsLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine {
  const label = typeof change.year === 'number'
    ? context.t('auditLogs.history.allocationsYear', { year: change.year })
    : context.t('auditLogs.history.allocations');
  const before = countText(change.before);
  const after = countText(change.after);
  if (change.changed && before === after) {
    return { text: context.t('auditLogs.history.distributionChanged', { label }) };
  }
  const suffix: string[] = [];
  if (typeof change.sourceYear === 'number') {
    suffix.push(context.t('auditLogs.history.copiedFrom', { source: String(change.sourceYear) }));
  }
  if (change.overwrite) suffix.push(context.t('auditLogs.history.overwriteManual'));
  return { label, before, after, ...(suffix.length > 0 ? { suffix } : {}) };
}

/** The property of a costed line each change names, by field (`auditLogs.history.calc.*`). */
const CALC_LINE_FIELDS: Readonly<Record<string, string>> = {
  line_calendar: 'calendar',
  line_quantity: 'quantity',
  line_unit: 'unit',
  line_unit_price: 'unitPrice',
  line_price_basis: 'priceBasis',
  line_frequency: 'frequency',
  line_days_per_month: 'daysPerMonth',
  line_period: 'period',
};

/** The copy preview's sentence for each calendar a column copy could not keep. */
const COPY_CALENDAR_FIELDS: Readonly<Record<string, string>> = {
  line_calendar_replaced: 'fallback',
  line_calendar_missing: 'missing',
  line_calendar_disabled: 'disabled',
};

/**
 * A stored decimal ('12450.5') grouped as the amounts of the history are, with its decimals kept
 * and the locale's decimal mark: a unit price or a number of days is never rounded here.
 */
function decimalText(value: unknown, locale: string): string {
  if (value === null || value === undefined || value === '') return DASH;
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value).trim());
  if (!match) return String(value);
  const mark = new Intl.NumberFormat(locale).formatToParts(1.5).find((part) => part.type === 'decimal')?.value ?? '.';
  return `${match[1]}${formatAmount(Number(match[2]), locale)}${match[3] ? `${mark}${match[3]}` : ''}`;
}

/** The line a change names: "Costed line Consultant", or "Costed line no. 2" when it has no description. */
function calcLineName(change: RecordHistoryChange, t: Translate): string {
  const name = typeof change.line === 'string' ? change.line.trim() : '';
  if (name) return t('auditLogs.history.calc.line', { name });
  return typeof change.lineNumber === 'number'
    ? t('auditLogs.history.calc.lineNumber', { number: change.lineNumber })
    : unnamedRecord('line', t);
}

/** A word of the costed lines editor (`ops:budgetTab.lines.*`), or the stored code. */
function editorWord(path: string, code: unknown, t: Translate): string {
  if (typeof code !== 'string' || !code) return DASH;
  const key = `ops:budgetTab.lines.${path}.${code}`;
  const value = t(key, { defaultValue: '' });
  return value && value !== key ? value : code;
}

function calcValueText(property: string, value: unknown, context: HistoryTextContext): string {
  switch (property) {
    case 'calendar':
      if (value === null || value === undefined || value === '') return context.t('auditLogs.history.calc.noCalendar');
      return isHiddenReference(value) ? unnamedRecord('calendar', context.t) : String(value);
    case 'unit':
      return editorWord('unitNames', value, context.t);
    case 'priceBasis':
      return editorWord('basis', value, context.t);
    case 'frequency':
      return editorWord('frequency', value, context.t);
    case 'daysPerMonth':
      return value === null || value === undefined ? context.t('ops:budgetTab.lines.fullTime') : decimalText(value, context.locale);
    case 'period': {
      if (!isPlainObject(value)) return DASH;
      const start = historyValueText(value.start, 'period_start', context);
      const end = historyValueText(value.end, 'period_end', context);
      return value.start === value.end ? start : context.t('auditLogs.history.calc.periodRange', { start, end });
    }
    default:
      return decimalText(value, context.locale);
  }
}

/**
 * What changed in the calculation of a budget column: a property of a costed line ("Costed line
 * Consultant, calendar: France → Germany"), the working days of a calendar when the lines are used
 * again ("Working days of France 2027: 218 → 217"), or a calendar a column copy could not keep, in
 * the words of the copy preview. Null for any other change.
 */
function calcLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine | null {
  const property = CALC_LINE_FIELDS[change.field];
  if (property) {
    return {
      label: context.t(`auditLogs.history.calc.${property}`, { line: calcLineName(change, context.t) }),
      ...(has(change, 'before') ? { before: calcValueText(property, change.before, context) } : {}),
      ...(has(change, 'after') ? { after: calcValueText(property, change.after, context) } : {}),
    };
  }
  if (change.field === 'calendar_days') {
    const calendar = typeof change.calendar === 'string' ? change.calendar.trim() : '';
    return {
      label: calendar
        ? context.t('auditLogs.history.calc.calendarDays', { calendar, year: change.year })
        : context.t('auditLogs.history.calc.calendarDaysNoName', { year: change.year }),
      before: decimalText(change.before, context.locale),
      after: decimalText(change.after, context.locale),
    };
  }
  const issue = COPY_CALENDAR_FIELDS[change.field];
  if (issue) {
    const name = typeof change.line === 'string' ? change.line.trim() : '';
    const line = name || context.t('ops:operations.copyBudget.lineNumber', { n: change.lineNumber ?? '' });
    const calendarName = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : unnamedRecord('calendar', context.t));
    return {
      text: context.t(`ops:operations.copyBudget.calendarIssue.${issue}`, {
        line,
        year: change.year,
        calendar: calendarName(issue === 'disabled' ? change.after : change.before),
        fallback: calendarName(change.after),
      }),
    };
  }
  return null;
}

/** A person's account type, as the users grid names it: Microsoft Entra, OpenID Connect, or Local when none. */
function accountTypeText(value: unknown, t: Translate): string {
  return t(`users.accountType.${value === 'entra' || value === 'oidc' ? value : 'local'}`);
}

/** A person's status, from the users screen's own list (`users.status.*`). */
function userStatusText(value: unknown, t: Translate): string {
  if (typeof value !== 'string' || !value) return DASH;
  const key = `users.status.${value}`;
  const label = t(key, { defaultValue: '' });
  return label && label !== key ? label : value;
}

/** A person's data access mode, in the words of the data access dialog. */
function accessModeText(value: unknown, t: Translate): string {
  if (value === 'all') return t('dataAccess.allData');
  if (value === 'limited') return t('auditLogs.history.dataAccessLimited');
  return DASH;
}

function sides(change: RecordHistoryChange, text: (value: unknown) => string): Pick<HistoryLine, 'before' | 'after'> {
  return {
    ...(has(change, 'before') ? { before: text(change.before) } : {}),
    ...(has(change, 'after') ? { after: text(change.after) } : {}),
  };
}

/**
 * The lines of a person and of a role in the words of their screens: the roles under their shown
 * name, the main role, the data access mode and the level of a node, a right from one level to
 * another, the role a copy was made from, the status and the account type. Null for any other field.
 */
function peopleLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine | null {
  const { t } = context;
  switch (change.field) {
    case 'primary_role':
      return { label: t('auditLogs.history.primaryRole'), ...sides(change, (value) => roleText(value, t)) };
    case 'data_access_mode':
      return { label: t('dataAccess.title'), ...sides(change, (value) => accessModeText(value, t)) };
    case 'data_access_node':
      return { label: t('dataAccess.accessLabel', { name: accessNodeText(change.node, t) }), ...sides(change, (value) => accessText(value, t)) };
    case 'permission':
      // No right reads as the roles page shows it: "None".
      return { label: rightText(change.resource, t), ...sides(change, (value) => rightLevelLabel(asTFunction(t), typeof value === 'string' && value ? value : 'none', change.resource)) };
    case 'duplicated_from':
      return typeof change.after === 'string' && change.after
        ? { text: t('auditLogs.history.duplicatedFrom', { name: roleText(change.after, t) }) }
        : null;
    default:
      break;
  }
  if (context.table !== 'users') return null;
  if (change.field === 'status') return { label: auditFieldLabel('status', t), ...sides(change, (value) => userStatusText(value, t)) };
  if (change.field === 'external_auth_provider') {
    return { label: t('users.columns.accountType'), ...sides(change, (value) => accountTypeText(value, t)) };
  }
  return null;
}

/** A changed field: its label, and the side(s) the write carried, or the full sentence of an event. */
function fieldLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine | null {
  if (change.field === 'source_deployment' || change.field === 'target_deployment') return deploymentLine(change, context.t);
  if (change.field === 'job_runner_instance_id' || (change.field === 'runner_instance_id' && context.table === 'interface_jobs')) {
    return { label: auditFieldLabel(change.field, context.t), ...sides(change, (value) => runnerText(value, context.t)) };
  }
  // An interface instance moved to another attachment.
  if (change.field === 'attachment_environment') {
    const text = (value: unknown) => (typeof value === 'string' && value ? environmentText(value, context.t) : DASH);
    return { label: context.t('auditLogs.history.attachment'), ...sides(change, text) };
  }
  // A hidden value speaks through its word: a document body changed, never its text.
  if (change.text) {
    return {
      text: context.t(`auditLogs.history.texts.${change.text}`, { defaultValue: change.text }),
    };
  }
  // A document's version numbers read as versions, not as a counter.
  if (change.field === 'current_version_number') {
    const before = has(change, 'before') ? change.before : undefined;
    const after = has(change, 'after') ? change.after : undefined;
    if (before !== undefined && after !== undefined) {
      return { text: context.t('auditLogs.history.versionChanged', { before: String(before), after: String(after) }) };
    }
    const number = after ?? before;
    return { text: context.t('auditLogs.history.versionNumber', { number: String(number) }) };
  }
  if (change.field === 'renewal_decision') {
    const code = String(change.after ?? '');
    if (code === 'undo') return { text: context.t('auditLogs.history.renewalUndone') };
    const key = RENEWAL_DECISION_KEYS[code];
    const decision = key ? context.t(key, { defaultValue: code }) : code;
    return { text: context.t('auditLogs.history.renewalDecided', { decision }) };
  }
  if (change.field === 'renewal_reason' && typeof change.after === 'string') {
    return { text: context.t('ops:contracts.renewal.reasonShown', { reason: change.after }) };
  }
  const calc = calcLine(change, context);
  if (calc) return calc;
  const event = eventLine(change, context);
  if (event) return event;
  if (context.table === 'users' || context.table === 'roles') {
    const people = peopleLine(change, context);
    if (people) return people;
  }
  if (change.field === 'dimension') return dimensionLine(change, context);
  // The exact number of a link, with the server, the application or the technology it belongs to.
  if (change.field === 'installed_version' && (isReference(change.on) || isHiddenReference(change.on))) {
    const name = `${auditFieldLabel(change.field, context.t, context.table)}, ${namedValue(change.on, 'record', context.t)}`;
    return {
      label: change.filled_by
        ? context.t('auditLogs.history.numberFilledBy', { name, source: context.t(`it:pages.inventory.sources.${change.filled_by}`, { defaultValue: change.filled_by }) })
        : name,
      ...(has(change, 'before') ? { before: historyValueText(change.before, change.field, context) } : {}),
      after: historyValueText(change.after, change.field, context),
    };
  }
  if (change.field === 'criterion') return criterionLine(change, context);
  if (change.field === 'link') return linkChangedLine(change, context);
  if (change.field === 'link_version') return linkVersionLine(change, context);
  if (change.field === 'effort_allocation_it' || change.field === 'effort_allocation_business') {
    return effortAllocationLine(change, context);
  }
  if (change.field === 'document_updated') return documentUpdatedLine(change, context.t);
  if (change.column && MEASURE_LABEL_KEYS[change.column]) return amountLine(change, context);
  // A column operation writes the measure itself, without its column context.
  if (MEASURE_LABEL_KEYS[change.field] && (has(change, 'before') || has(change, 'after'))) {
    return amountLine(change, context);
  }
  if (!has(change, 'before') && !has(change, 'after')) return null;
  // A writer's flag (`protocols_changed: true`) is a sentence, as in the audit log detail.
  if (isFlag(change.field, change.after) && !change.before) {
    return { text: auditFieldLabel(change.field, context.t, context.table) };
  }
  return {
    label: auditFieldLabel(change.field, context.t, context.table),
    ...(has(change, 'before') ? { before: historyValueText(change.before, change.field, context) } : {}),
    ...(has(change, 'after') ? { after: historyValueText(change.after, change.field, context) } : {}),
  };
}

function roundInputLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine | null {
  if (change.field === 'line') return eventLine(change, context);
  if (change.field === 'lines') {
    const label = auditFieldLabel('lines', context.t);
    const before = countText(change.before);
    const after = countText(change.after);
    if (change.changed && before === after) {
      return { text: context.t('auditLogs.history.distributionChanged', { label }) };
    }
    return { label, before, after };
  }
  // The full-time equivalent is a stored decimal: it takes the decimal mark of the language.
  if (change.field === 'fte' && (has(change, 'before') || has(change, 'after'))) {
    return {
      label: auditFieldLabel('fte', context.t, context.table),
      ...(has(change, 'before') ? { before: decimalText(change.before, context.locale) } : {}),
      ...(has(change, 'after') ? { after: decimalText(change.after, context.locale) } : {}),
    };
  }
  return fieldLine(change, context);
}

/**
 * The budget lines of a contract the reader may not read, counted: "and 2 lines outside your
 * access" after the lines the same entry names, or a sentence of its own when it names none.
 */
function outsideLine(change: RecordHistoryChange, changes: RecordHistoryChange[], t: Translate): HistoryLine | null {
  if (change.event !== 'added' && change.event !== 'removed') return null;
  const count = Number(change.event === 'added' ? change.after : change.before);
  if (!Number.isFinite(count) || count <= 0) return null;
  const named = changes.some((other) => other.field === 'budget_line' && other.event === change.event);
  return {
    text: t(named ? 'auditLogs.history.outsideAccess.and' : `auditLogs.history.outsideAccess.${change.event}`, { count }),
  };
}

/** A share as stored for a year: a percentage, an amount, or the whole line (null). */
function costShareText(value: unknown, context: HistoryTextContext): string {
  if (isPlainObject(value) && typeof value.pct === 'number') return percentText(value.pct, context.locale);
  if (isPlainObject(value) && typeof value.amount === 'number') return amountText(value.amount, context.locale);
  return context.t('auditLogs.history.wholeLine');
}

/** The row a covered member's time is valued at: its label, or the contributor profile's cost (null). */
function coveredRateText(value: unknown, t: Translate): string {
  if (!isPlainObject(value)) return t('auditLogs.history.coveredRateCard');
  return typeof value.label === 'string' && value.label.trim() ? value.label.trim() : t('auditLogs.history.coveredRateUnnamed');
}

/** A change of the costs: a line's share or an entered cost's amount, per year; the others as any field. */
function costLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine | null {
  if (change.field === 'covered_rate') {
    return {
      label: context.t('auditLogs.history.coveredRate', { name: historyValueText(change.member, 'covered_member', context) }),
      before: coveredRateText(change.before, context.t),
      after: coveredRateText(change.after, context.t),
    };
  }
  if (change.field === 'cost_share' && typeof change.year === 'number') {
    return {
      label: context.t('auditLogs.history.costShareYear', { year: change.year }),
      ...(has(change, 'before') ? { before: costShareText(change.before, context) } : {}),
      ...(has(change, 'after') ? { after: costShareText(change.after, context) } : {}),
    };
  }
  if (change.field === 'amount' && typeof change.year === 'number') {
    return {
      label: context.t('auditLogs.history.costAmountYear', { year: change.year }),
      ...(has(change, 'before') ? { before: amountText(change.before, context.locale) } : {}),
      ...(has(change, 'after') ? { after: amountText(change.after, context.locale) } : {}),
    };
  }
  return fieldLine(change, context);
}

/** A photo of the budget: its kind is the entry's title (`historyChildTitle`), its total the one line. */
function costBaselineLine(change: RecordHistoryChange, context: HistoryTextContext): HistoryLine | null {
  if (change.field === 'cost_baseline_kind') return null;
  if (change.field === 'cost_baseline_total') {
    return { label: context.t('auditLogs.history.costBaselineTotal'), ...(has(change, 'after') ? { after: amountText(change.after, context.locale) } : {}) };
  }
  return fieldLine(change, context);
}

/** The sheets of a record whose fields the history reads by their own table, as the audit log detail does. */
const CHILD_SHEET_TABLES: Readonly<Record<string, string>> = {
  'assets.hardware': 'asset_hardware_info',
  'assets.support': 'asset_support_info',
  'interfaces.interface_job': 'interface_jobs',
  'interfaces.binding': 'interface_bindings',
  // The flows of an interface; its other sets have no label of their own by table.
  'interfaces.set': 'interface_legs',
};

/** What is no field of a list keeps its place: an event, an amount, a renewal decision and its reason, a costed line, a right of a role and the role it was copied from, a node of a person's data access. */
function keepsItsPlace(change: RecordHistoryChange): boolean {
  return Boolean(change.event || change.column || change.resource || MEASURE_LABEL_KEYS[change.field]
    || CALC_LINE_FIELDS[change.field] || COPY_CALENDAR_FIELDS[change.field] || change.field.startsWith('renewal_'))
    || ['calendar_days', 'duplicated_from', 'data_access_node'].includes(change.field);
}

/**
 * The lines of an entry, its fields in the order of the audit log: alphabetical, in the reader's
 * language. Not those of a set, where one entry holds the fields of several elements (the flows of
 * an interface), each under its own.
 */
function orderedLines(changes: RecordHistoryChange[], context: HistoryTextContext): Array<HistoryLine | null> {
  const entries = changes.map((change) => ({ change, line: fieldLine(change, context) }));
  const isField = ({ change, line }: (typeof entries)[number]) => line !== null && !keepsItsPlace(change);
  const fields = sortByFieldLabel(entries.filter(isField), context.locale, ({ change, line }) => (
    { label: line?.label ?? line?.text ?? '', key: change.field }
  ));
  return entries.map((entry) => (isField(entry) ? fields.shift()!.line : entry.line));
}

/** Every line an entry shows, newest entry first as the service returns it. */
export function historyLines(item: RecordHistoryItem, entryContext: HistoryTextContext): HistoryLine[] {
  const sheetTable = CHILD_SHEET_TABLES[`${entryContext.table ?? ''}.${item.subject.kind}`];
  const context = sheetTable ? { ...entryContext, table: sheetTable } : entryContext;
  const changes = item.changes ?? [];
  if (changes.some((change) => change.field === 'budget_lines_outside')) {
    return changes
      .map((change) => (change.field === 'budget_lines_outside' ? outsideLine(change, changes, context.t) : fieldLine(change, context)))
      .filter((line): line is HistoryLine => line !== null);
  }
  const lines = item.subject.kind === 'amounts'
    ? changes.map((change) => amountLine(change, context))
    : item.subject.kind === 'allocations'
      ? changes.map((change) => allocationsLine(change, context))
      : item.subject.kind === 'round_input'
        ? changes.map((change) => roundInputLine(change, context))
        : item.subject.kind === 'cost_share' || item.subject.kind === 'cost_item'
          ? changes.map((change) => costLine(change, context))
          : item.subject.kind === 'cost_baseline'
            ? changes.map((change) => costBaselineLine(change, context))
            : item.subject.kind === 'set'
              ? changes.map((change) => fieldLine(change, context))
              : orderedLines(changes, context);
  // One change made to several interfaces: how many others it reached.
  const others = item.scope?.interfaces ?? 0;
  if (others > 0) {
    lines.push({ text: context.t('auditLogs.history.scopeOthers', { count: others }) });
  }
  return lines.filter((line): line is HistoryLine => line !== null);
}

export const RECORD_HISTORY_UNNAMED_KINDS: readonly string[] = UNNAMED_KINDS;
