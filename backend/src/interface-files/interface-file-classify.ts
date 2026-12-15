import { validate as isUuid } from 'uuid';
import { CANNOT_BE_CLEARED, readImportCell } from '../common/csv-sheet/clear';
import { rowProblemErrors, type ImportReportError } from '../common/csv-sheet/master-data';
import type { CsvDataRow } from '../common/csv-sheet/types';
import { sameStoredValue } from '../common/csv-sheet/unchanged';
import { parseReferenceNumber } from '../common/parse-item-number';
import { ENVIRONMENTS } from '../interfaces/services/interfaces-base.service';
import { INTERFACE_FILE_ROW_TYPES, interfaceFileColumnUse, type InterfaceFileColumn, type InterfaceFileRowType } from './interface-file-columns';
import {
  readDeploymentDesignation, readDesignation, readDesignationList, writeDeploymentDesignation, type InterfaceFileDesignation,
} from './interface-file-designations';

/**
 * The check of an interface file, without the database: each row read against the stored records it names
 * (`InterfaceFileState`, read beforehand by sets) and classified. A row whose `ref` holds an id (`INT-n` for
 * an interface) updates that record, or leaves it unchanged; without one, or with a `#label`, it finds its
 * record by its natural key: none creates one, one is taken over (`matched`), several refuse the row. Legs,
 * usages and links are found by their composite keys. A blank cell keeps the stored value, `-` clears it.
 * The file never deletes, never moves an instance to another attachment, never changes who owns a value
 * (a private leg or usage, or a shared one through its definition or configuration), never changes the
 * route of an interface: those rows are refused, for the interface screen. Without the Infrastructure read
 * right (`linksReadable` false), every link row is refused before anything of it is resolved.
 */

export const INTERFACE_FILE_TECHNICAL = ['source_endpoint', 'target_endpoint', 'trigger_details', 'env_job_name',
  'authentication_mode', 'monitoring_url', 'env_notes', 'status'] as const;
type Technical = Record<(typeof INTERFACE_FILE_TECHNICAL)[number] | 'integration_tool_application_id', string | null>;
const LEG_VALUES = ['trigger_type', 'integration_pattern', 'data_format', 'job_name'] as const;
type LegValues = Record<(typeof LEG_VALUES)[number], string | null>;
type Ends = { source_instance_id: string; target_instance_id: string };

export type InterfaceFileState = {
  applications: Array<{ id: string; reference: string }>;
  companies: Array<{ id: string; item_number: number; name: string }>;
  connections: Array<{ id: string; reference: string }>;
  deployments: Array<{ id: string; application_id: string; environment: string; name: string | null; company_ids: string[] }>;
  interfaces: Array<{ id: string; reference: string; business_code: string | null; name: string; business_purpose: string | null; data_category: string | null;
    source_application_id: string; target_application_id: string; route: string; lifecycle: string | null; middleware: string[] }>;
  legs: Array<LegValues & { id: string; interface_id: string; leg_type: string; shared_leg_id: string | null }>;
  definitions: Array<LegValues & { id: string; name: string; leg_type: string; business_application_id: string; middleware_application_id: string }>;
  configurations: Array<Technical & Ends & { id: string; shared_leg_id: string }>;
  instances: Array<{ id: string; interface_id: string; environment: string; name: string | null; lifecycle: string | null; company_ids: string[] }>;
  usages: Array<Technical & Ends & { id: string; interface_instance_id: string | null; interface_leg_id: string; shared_config_id: string | null }>;
  links: Array<{ id: string; connection_id: string; interface_binding_id: string | null; shared_config_id: string | null; notes: string | null }>;
  /** False without the Infrastructure read right: connections and links are then neither read nor named. */
  linksReadable: boolean;
};

export type InterfaceFileOutcome = 'create' | 'update' | 'unchanged' | 'ambiguous' | 'error';
/**
 * One row of the file: `handle` is the stored id of its record, else `new:<line>` for the record it creates
 * (`auto:<interface>:<environment>` names the instance a usage without instance creates, announced by
 * `warning` on its first usage); `ref` names the record in the answer (`INT-n`, an id, or for a leg, a usage
 * or a link what the row writes); `name` its stored name, else `ref`; `fields` the columns an update changes;
 * `takes` the stored instance a usage without instance takes.
 */
export type InterfaceFileRowResult = {
  row: number; type: InterfaceFileRowType | null; outcome: InterfaceFileOutcome; handle: string | null; ref: string | null;
  name: string | null; matched: boolean; fields: string[]; takes?: string; error?: ImportReportError; warning?: ImportReportError;
  /** What the load writes, by column: every value given to create the record, the changed ones to update it (ids resolved, `-` as null). */
  values?: Record<string, unknown>;
  /** The handles of the records the row hangs on (`interface`, `leg`, `instance`, `definition`, `configuration`, `owner`...). */
  of?: Record<string, string | null>;
};

/** The kinds in the order they are classified: each names only kinds before it. */
const ORDER: InterfaceFileRowType[] = ['interface', 'definition', 'leg', 'configuration', 'instance', 'usage', 'link'];
const LABELLED = new Set<InterfaceFileRowType>(['interface', 'definition', 'configuration', 'instance']);
const LEG_TYPES = ['extract', 'transform', 'load', 'direct'];

type Next = string | null | undefined; // undefined: blank, kept; null: `-`, cleared
type Field = [InterfaceFileColumn, unknown, unknown, boolean?]; // column, stored, next, clearable
type Classified = {
  id: string | null; ref?: string | null; name?: string | null; matched?: boolean; fields?: string[];
  /** The record the row names, and the business code it gives (`code:<X>`): each taken by one row only. */
  key: string; code?: string;
  takes?: string; creates?: { handle: string; iface: string; env: string }; register?: (handle: string) => void;
  given?: Record<string, unknown>; of?: Record<string, string | null>;
};
type Pair = { source: string | null; target: string | null };
type Leg = { handle: string; legType: string; definition: string | null };
type Iface = InterfaceFileState['interfaces'][number];
/** At most five other lines of a doubled row, and their number. */
const others = (lines: number[], own: number) => ({ lines: lines.slice(0, 6).filter((line) => line !== own).slice(0, 5).join(', '), total: String(lines.length - 1) });
const add = <K, V>(map: Map<K, V[]>, k: K, value: V) => { const list = map.get(k); if (list) list.push(value); else map.set(k, [value]); };

class Refusal extends Error {
  constructor(readonly code: string, readonly column: string | undefined, message: string, readonly params: Record<string, string> = {}) {
    super(message);
  }
}
function refuse(code: string, column: string | undefined, message: string, params: Record<string, string> = {}): never {
  throw new Refusal(code, column, message, params);
}
/** A name as a natural key, as SQL compares it (`lower(btrim(name))`): outer spaces only, then lower case. */
export const nameKey = (text: string | null | undefined) => (text ?? '').replace(/^ +| +$/g, '').toLowerCase();
const key = nameKey;
const sorted = (ids: readonly string[] | null | undefined) => [...(ids ?? [])].sort();
const same = (stored: unknown, next: unknown) => (Array.isArray(stored) || Array.isArray(next)
  ? sameStoredValue(sorted(stored as string[]), sorted(next as string[]))
  : sameStoredValue(typeof stored === 'string' ? stored.trim() : stored, next));
/** The values `fields` give, by column (null for `-`). */
const givenOf = (fields: Field[]) => Object.fromEntries(fields.filter(([, , next]) => next !== undefined).map(([column, , next]) => [column, next]));
const pairOf = (row: Ends | undefined): Pair | undefined => row && { source: row.source_instance_id, target: row.target_instance_id };
/** The `#label` a row's `ref` holds, if any. */
const labelOf = (row: CsvDataRow) => (row.cells.ref?.trim().startsWith('#') ? row.cells.ref.trim() : null);

export function classifyInterfaceFile(rows: CsvDataRow[], state: InterfaceFileState): InterfaceFileRowResult[] {
  return new FileClassifier(state).run(rows);
}

class FileClassifier {
  private readonly results = new Map<CsvDataRow, InterfaceFileRowResult>();
  /** `<kind>#label` to the handle of its row, null when that row is refused. */
  private readonly labels = new Map<string, string | null>();
  private readonly codes = new Map<string, string>();
  private readonly newLegs: Array<Leg & { iface: string }> = [];
  private readonly newInstances: Array<{ handle: string; iface: string; env: string }> = [];
  private readonly newUsages = new Map<string, { handle: string; shared: boolean }>();
  private readonly pairs = new Map<string, Pair & { definition: string }>();
  private row!: CsvDataRow;

  private readonly byReference: Map<string, Iface>;
  private readonly byCode: Map<string, Iface>;
  /** `new:<line>` to the label of its row, which names it in an answer. */
  private readonly labelOfHandle = new Map<string, string>();
  /** The stored business codes a row of the file changes or clears. */
  private readonly freedCodes = new Set<string>();

  constructor(private readonly state: InterfaceFileState) {
    this.byReference = new Map(state.interfaces.map((i) => [i.reference, i]));
    this.byCode = new Map(state.interfaces.flatMap((i) => (i.business_code ? [[i.business_code, i] as const] : [])));
  }

  run(rows: CsvDataRow[]): InterfaceFileRowResult[] {
    const typed = new Map<CsvDataRow, InterfaceFileRowType>();
    for (const row of rows) this.attempt(row, null, () => typed.set(row, this.typeOf(row)));
    const labelled = [...typed].filter(([row, type]) => LABELLED.has(type) && labelOf(row));
    const lines = new Map<string, number[]>();
    for (const [row, type] of labelled) add(lines, `${type}${labelOf(row)}`, row.line);
    for (const [row, type] of labelled) {
      const label = `${type}${labelOf(row)}`;
      if (lines.get(label)!.length > 1) {
        this.labels.set(label, null);
        this.attempt(row, type, () => refuse('INTERFACE_FILE_LABEL_DUPLICATE', 'ref', `${labelOf(row)} names several rows.`,
          { value: labelOf(row)!, ...others(lines.get(label)!, row.line) }));
      }
    }
    const autos = new Set<string>();
    for (const [row, type] of typed) {
      const number = type === 'interface' ? parseReferenceNumber(row.cells.ref, 'INT', { prefixRequired: true }) : null;
      const stored = number === null ? undefined : this.byReference.get(`INT-${number}`);
      const code = readImportCell(row.cells.business_code);
      if (stored?.business_code && (code.kind === 'clear' || (code.kind === 'value' && code.text !== stored.business_code))) this.freedCodes.add(stored.business_code);
    }
    for (const kind of ORDER) {
      const classified = new Map<CsvDataRow, Classified>();
      for (const [row, type] of typed) {
        if (type === kind && !this.results.has(row)) this.attempt(row, type, () => classified.set(row, this.classify(kind)));
      }
      const claims = new Map<string, number[]>();
      for (const [row, done] of classified) {
        add(claims, done.key, row.line);
        if (done.code) add(claims, `code:${done.code}`, row.line);
      }
      for (const [row, done] of classified) {
        const codeClaims = done.code ? claims.get(`code:${done.code}`)! : [];
        const claimed = codeClaims.length > 1 ? codeClaims : claims.get(done.key)!;
        this.attempt(row, kind, () => {
          if (claimed.length > 1) refuse('INTERFACE_FILE_DUPLICATE_ROW', undefined, 'Several rows name the same record.', others(claimed, row.line));
          const handle = done.id ?? `new:${row.line}`;
          done.register?.(handle);
          if (LABELLED.has(kind) && labelOf(row)) {
            this.labels.set(`${kind}${labelOf(row)}`, handle);
            this.labelOfHandle.set(handle, labelOf(row)!);
          }
          const fields = done.fields ?? [];
          const ref = done.ref ?? done.id;
          const created = done.creates && !autos.has(done.creates.handle) ? done.creates : undefined;
          if (created) autos.add(created.handle);
          const given = done.given ?? {};
          const values = done.id ? Object.fromEntries(Object.entries(given).filter(([column]) => fields.includes(column))) : given;
          this.results.set(row, { row: row.line, type: kind, outcome: !done.id ? 'create' : fields.length ? 'update' : 'unchanged',
            handle, ref, name: done.name ?? ref, matched: !!done.matched, fields, values, of: done.of, ...(done.takes ? { takes: done.takes } : {}),
            ...(created ? { warning: { row: row.line, column: 'instance', code: 'INTERFACE_FILE_INSTANCE_CREATED',
              message: `An instance of ${created.iface} in ${created.env} will be created for this usage.`, params: { interface: created.iface, environment: created.env } } } : {}) });
        });
      }
      // A refused labelled row: the rows that name its label are refused in turn.
      for (const [row, type] of typed) {
        if (type === kind && LABELLED.has(kind) && labelOf(row) && this.results.get(row)?.error) this.labels.set(`${kind}${labelOf(row)}`, null);
      }
    }
    return rows.map((row) => this.results.get(row)!);
  }

  /** Runs one step of a row; a refusal becomes the row's result. */
  private attempt(row: CsvDataRow, type: InterfaceFileRowType | null, step: () => void): void {
    this.row = row;
    try {
      step();
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      const params = { ...(error.column ? { column: error.column } : {}), ...error.params };
      this.results.set(row, { row: row.line, type, outcome: error.code === 'INTERFACE_FILE_AMBIGUOUS' ? 'ambiguous' : 'error', handle: null,
        ref: null, name: null, matched: false, fields: [], error: { row: row.line, message: error.message, code: error.code, ...(error.column ? { column: error.column } : {}), params } });
    }
  }

  private typeOf(row: CsvDataRow): InterfaceFileRowType {
    const [problem] = rowProblemErrors(row);
    if (problem) refuse(problem.code ?? 'INTERFACE_FILE_VALUE_INVALID', problem.column, problem.message);
    const text = row.cells.row_type?.trim().toLowerCase() || refuse('INTERFACE_FILE_VALUE_REQUIRED', 'row_type', 'row_type is required.');
    const type = INTERFACE_FILE_ROW_TYPES.find((known) => known === text)
      ?? refuse('INTERFACE_FILE_ROW_TYPE_INVALID', 'row_type', `"${text}" is not a row type.`, { value: text });
    for (const [column, cell] of Object.entries(row.cells)) {
      if (cell.trim() && !interfaceFileColumnUse(column, type)) {
        refuse('INTERFACE_FILE_COLUMN_NOT_ALLOWED', column, `The ${column} column does not belong to a ${type} row.`, { row_type: type });
      }
    }
    return type;
  }

  private classify(kind: InterfaceFileRowType): Classified {
    switch (kind) {
      case 'interface': return this.interfaceRow();
      case 'definition': return this.definitionRow();
      case 'leg': return this.legRow();
      case 'configuration': return this.configurationRow();
      case 'instance': return this.instanceRow();
      case 'usage': return this.usageRow();
      default: return this.linkRow();
    }
  }

  // Cells ------------------------------------------------------------------------------------------

  private next(column: InterfaceFileColumn): Next {
    const cell = readImportCell(this.row.cells[column]);
    return cell.kind === 'blank' ? undefined : cell.kind === 'clear' ? null : cell.text;
  }
  private value(column: InterfaceFileColumn): string | undefined {
    const next = this.next(column);
    return next === null ? refuse(CANNOT_BE_CLEARED, column, `${column} cannot be cleared.`) : next;
  }
  private required(column: InterfaceFileColumn): string {
    return this.value(column) ?? refuse('INTERFACE_FILE_VALUE_REQUIRED', column, `${column} is required to create this row.`);
  }
  private resolved<T>(column: InterfaceFileColumn, resolve: (text: string) => T, clearable = true): T | null | undefined {
    const next = clearable ? this.next(column) : this.value(column);
    return next == null ? next : resolve(next);
  }
  /** Updated columns; `-` on a column that cannot be cleared refuses the row. */
  private changes(fields: Field[]): string[] {
    return fields.filter(([column, stored, next, clearable]) => {
      if (next === null && !clearable) refuse(CANNOT_BE_CLEARED, column, `${column} cannot be cleared.`);
      return next !== undefined && !same(stored, next);
    }).map(([column]) => column);
  }
  /** A value the file cannot change: refused when it differs from the stored one. */
  private keep(code: string, column: InterfaceFileColumn, stored: unknown, next: unknown): void {
    if (next !== undefined && !same(stored, next)) refuse(code, column, `${column} cannot change through the file: use the interface screen.`, { value: this.row.cells[column]?.trim() ?? '' });
  }
  private pick<T>(found: T[], column: InterfaceFileColumn, value: string, name: (record: T) => string): T | undefined {
    if (found.length > 1) refuse('INTERFACE_FILE_AMBIGUOUS', column, `"${value}" matches ${found.length} records.`, { value, candidates: found.map(name).join(', ') });
    return found[0];
  }
  /** A record a candidate list names: a record the file creates by its row's label, else its line, as `lines` does. */
  private nameOf(handle: string): string {
    return handle.startsWith('new:') ? this.labelOfHandle.get(handle) ?? handle.slice(4) : handle;
  }
  private notFound(column: InterfaceFileColumn, value: string): never {
    return refuse('INTERFACE_FILE_NOT_FOUND', column, `"${value}" was not found.`, { value });
  }
  /** What the row writes in `columns`, as the answer names a leg, a usage or a link. */
  private written(...columns: InterfaceFileColumn[]): string {
    return columns.map((column) => this.row.cells[column]?.trim()).filter(Boolean).join(' ');
  }

  // References -------------------------------------------------------------------------------------

  private application(column: InterfaceFileColumn, designation: InterfaceFileDesignation | null, text: string): string {
    if (!designation || !('number' in designation)) refuse('INTERFACE_FILE_VALUE_INVALID', column, `Write an application by its reference (APP-n): "${text}".`, { value: text });
    return this.state.applications.find((app) => app.reference === `APP-${designation.number}`)?.id ?? this.notFound(column, text);
  }
  private app(column: InterfaceFileColumn): string | null | undefined {
    return this.resolved(column, (text) => this.application(column, readDesignation('application', text), text));
  }
  private company(column: InterfaceFileColumn, designation: InterfaceFileDesignation | null, text: string): string {
    if (!designation) refuse('INTERFACE_FILE_VALUE_INVALID', column, `"${text}" is not a company.`, { value: text });
    const found = 'number' in designation ? this.state.companies.filter((company) => company.item_number === designation.number)
      : this.state.companies.filter((company) => key(company.name) === key(designation.text));
    return (this.pick(found, column, text, (company) => `COMP-${company.item_number}`) ?? this.notFound(column, text)).id;
  }
  private deployment(column: InterfaceFileColumn): string | undefined {
    return this.resolved(column, (text) => {
      const read = readDeploymentDesignation(text)
        ?? refuse('INTERFACE_FILE_VALUE_INVALID', column, `"${text}" is not a deployment: APP-n, then environment[/name][:Company 1|Company 2].`, { value: text });
      const app = this.application(column, { number: read.application }, text);
      const companies = sorted(read.companies.map((designation) => this.company(column, designation, text)));
      const found = this.state.deployments.filter((d) => d.application_id === app && d.environment === read.environment
        && key(d.name) === key(read.name) && same(d.company_ids, companies));
      const companyOf = (companyId: string) => this.state.companies.find((company) => company.id === companyId)!;
      return (this.pick(found, column, text, (d) => writeDeploymentDesignation(`APP-${read.application}`, d.environment, d.name,
        d.company_ids.map((companyId) => ({ name: '', item_number: companyOf(companyId).item_number, homonym: true })))) ?? this.notFound(column, text)).id;
    }, false) as string | undefined;
  }
  /** An interface, a definition, a configuration or an instance named by `#label`, by id, or an interface by `INT-n` or business code. */
  private reference(kind: 'interface' | 'definition' | 'configuration' | 'instance', column: InterfaceFileColumn, text: string): string {
    if (text.startsWith('#')) {
      if (!this.labels.has(`${kind}${text}`)) this.notFound(column, text);
      return this.labels.get(`${kind}${text}`) ?? refuse('INTERFACE_FILE_REF_REFUSED', column, `${text} names a refused row.`, { value: text });
    }
    if (kind === 'interface') {
      // A business code may read as a reference (`INT-007`): both are looked for, two interfaces are ambiguous.
      const number = parseReferenceNumber(text, 'INT', { prefixRequired: true });
      // The exact reference of an interface (as the export writes it) names it, whatever the business codes.
      const exact = this.byReference.get(text);
      if (exact) return exact.id;
      const found = [...new Set([this.codes.get(text) ?? this.byCode.get(text)?.id,
        number === null ? undefined : this.byReference.get(`INT-${number}`)?.id].filter((id): id is string => !!id))];
      return this.pick(found, column, text, (handle) => this.state.interfaces.find((i) => i.id === handle)?.reference ?? this.nameOf(handle)) ?? this.notFound(column, text);
    }
    if (!isUuid(text)) refuse('INTERFACE_FILE_VALUE_INVALID', column, `"${text}" is neither an id nor a #label.`, { value: text });
    const records: Array<{ id: string }> = { definition: this.state.definitions, configuration: this.state.configurations, instance: this.state.instances }[kind];
    return records.find((record) => record.id === text.toLowerCase())?.id ?? this.notFound(column, text);
  }
  /** The record a row's own `ref` names by id, or its `#label`. */
  private own<T extends { id: string }>(records: T[]): { label: string | null; stored: T | undefined } {
    const ref = this.value('ref');
    if (!ref || ref.startsWith('#')) return { label: ref ?? null, stored: undefined };
    if (!isUuid(ref)) refuse('INTERFACE_FILE_VALUE_INVALID', 'ref', `"${ref}" is neither an id nor a #label.`, { value: ref });
    return { label: null, stored: records.find((record) => record.id === ref.toLowerCase()) ?? this.notFound('ref', ref) };
  }
  private technical(stored: Technical | undefined): Field[] {
    return [...INTERFACE_FILE_TECHNICAL.map((column): Field => [column, stored?.[column], this.next(column), column !== 'status']),
      ['integration_tool', stored?.integration_tool_application_id, this.app('integration_tool'), true]];
  }
  /** The two deployments a row ends with, its own or `fallback`; the environment columns must be theirs. */
  private ends(fallback: Pair | undefined, source: string | undefined, target: string | undefined): Pair {
    const pair = { source: source ?? fallback?.source ?? null, target: target ?? fallback?.target ?? null };
    for (const [column, id] of [['source_environment', pair.source], ['target_environment', pair.target]] as const) {
      const written = this.next(column);
      const environment = this.state.deployments.find((d) => d.id === id)?.environment;
      if (written && environment && written !== environment) {
        refuse('INTERFACE_FILE_ENVIRONMENT_MISMATCH', column, `${column} "${written}" is not the deployment's (${environment}).`, { value: written, environment });
      }
    }
    return pair;
  }
  private legsOf(iface: string, legType: string): Leg {
    const legs: Leg[] = [...this.state.legs.filter((leg) => leg.interface_id === iface)
      .map((leg) => ({ handle: leg.id, legType: leg.leg_type, definition: leg.shared_leg_id })), ...this.newLegs.filter((leg) => leg.iface === iface)];
    const types = legs.map((leg) => leg.legType);
    if (new Set(types).size < types.length) {
      refuse('INTERFACE_FILE_AMBIGUOUS', 'leg_type', 'The interface has two legs of one type: name this usage on the interface screen.',
        { value: legType, candidates: legs.filter((leg) => types.indexOf(leg.legType) !== types.lastIndexOf(leg.legType)).map((leg) => leg.handle).join(', ') });
    }
    return legs.find((leg) => leg.legType === legType) ?? this.notFound('leg_type', legType);
  }
  private instanceOf(handle: string): { iface: string; env: string } {
    const stored = this.state.instances.find((p) => p.id === handle);
    return stored ? { iface: stored.interface_id, env: stored.environment } : this.newInstances.find((p) => p.handle === handle)!;
  }
  /** The deployments and definition of a configuration, as the file leaves them. */
  private configuration(handle: string): Pair & { definition: string } {
    const stored = this.state.configurations.find((c) => c.id === handle);
    return this.pairs.get(handle) ?? { ...pairOf(stored)!, definition: stored!.shared_leg_id };
  }

  // Rows -------------------------------------------------------------------------------------------

  private interfaceRow(): Classified {
    const ref = this.value('ref');
    const label = ref?.startsWith('#') ? ref : null;
    let stored: Iface | undefined;
    if (ref && !label) {
      const number = parseReferenceNumber(ref, 'INT', { prefixRequired: true })
        ?? refuse('INTERFACE_FILE_VALUE_INVALID', 'ref', `"${ref}" is neither INT-n nor a #label.`, { value: ref });
      stored = this.byReference.get(`INT-${number}`) ?? this.notFound('ref', ref);
    }
    const [code, name, source, target, route] = [this.next('business_code'), this.value('name'), this.app('source_application'),
      this.app('target_application'), this.value('route_type')];
    const middleware = this.resolved('middleware_applications', (text) => sorted(readDesignationList('application', text)
      .map((designation) => this.application('middleware_applications', designation, text))));
    const matched = !stored;
    const byCode = code ? this.state.interfaces.filter((i) => i.business_code === code) : [];
    const byName = name && source && target ? this.state.interfaces.filter((i) => key(i.name) === key(name)
      && i.source_application_id === source && i.target_application_id === target) : [];
    // A new code on the name and applications of an interface without code: that one, or a new one? The row says it by its ref.
    const uncoded = !stored && code && !byCode.length ? byName.filter((i) => !i.business_code) : [];
    if (uncoded.length) {
      refuse('INTERFACE_FILE_AMBIGUOUS', 'business_code', `"${code}" is a new code, and ${uncoded.map((i) => i.reference).join(', ')} has this name and these applications without one: write its reference in ref to update it.`,
        { value: code!, candidates: uncoded.map((i) => i.reference).join(', ') });
    }
    stored ??= this.pick(code ? byCode : byName, 'ref', code ?? name ?? '', (i) => i.reference);
    // A code another stored interface keeps: two interfaces would share it.
    const holder = code && code !== stored?.business_code ? this.byCode.get(code) : undefined;
    if (holder && holder.id !== stored?.id && !this.freedCodes.has(code!)) {
      refuse('INTERFACE_FILE_CODE_TAKEN', 'business_code', `${holder.reference} already has the business code "${code}".`, { value: code!, interface: holder.reference });
    }
    const taken = code && code !== stored?.business_code ? code : undefined;
    const register = (handle: string) => { if (code) this.codes.set(code, handle); };
    const fields: Field[] = [['business_code', stored?.business_code, code, true], ['name', stored?.name, name],
      ['business_purpose', stored?.business_purpose, this.next('business_purpose')], ['data_category', stored?.data_category, this.next('data_category')],
      ['lifecycle', stored?.lifecycle, this.next('lifecycle')]];
    if (stored) {
      for (const [column, was, next] of [['source_application', stored.source_application_id, source], ['target_application', stored.target_application_id, target],
        ['route_type', stored.route, route], ['middleware_applications', stored.middleware, middleware]] as const) this.keep('INTERFACE_FILE_ROUTE_CHANGED', column, was, next);
      return { id: stored.id, ref: stored.reference, name: stored.name, matched, key: stored.id, code: taken, register, fields: this.changes(fields), given: givenOf(fields) };
    }
    for (const column of ['name', 'business_purpose', 'source_application', 'target_application'] as const) this.required(column);
    if (route !== 'direct' && route !== 'via_middleware') refuse('INTERFACE_FILE_VALUE_INVALID', 'route_type', `"${this.required('route_type')}" is not a route type.`, { value: route! });
    if (route === 'via_middleware' && !middleware?.length) this.required('middleware_applications');
    if (route === 'direct' && middleware?.length) refuse('INTERFACE_FILE_VALUE_INVALID', 'middleware_applications', 'A direct interface has no middleware.');
    this.required('data_category');
    return { id: null, name, key: label ?? `${key(name)}:${source}:${target}`, code: taken, register,
      given: { ...givenOf(fields), source_application: source, target_application: target, route_type: route, middleware_applications: middleware ?? [] } };
  }

  private definitionRow(): Classified {
    const { label, stored: byId } = this.own(this.state.definitions);
    const [name, legType, business, middleware] = [this.value('name'), this.value('leg_type'), this.app('business_application'), this.app('middleware_application')];
    const stored = byId ?? this.pick(name && legType && business && middleware ? this.state.definitions.filter((d) => key(d.name) === key(name)
      && d.leg_type === legType && d.business_application_id === business && d.middleware_application_id === middleware) : [], 'ref', name ?? '', (d) => d.id);
    const values: Field[] = [['name', stored?.name, name], ...LEG_VALUES.map((column): Field => [column, stored?.[column], this.next(column), column === 'job_name'])];
    if (stored) {
      for (const [column, was, next] of [['leg_type', stored.leg_type, legType], ['business_application', stored.business_application_id, business],
        ['middleware_application', stored.middleware_application_id, middleware]] as const) this.keep('INTERFACE_FILE_REF_MISMATCH', column, was, next);
      return { id: stored.id, name: stored.name, matched: !byId, key: stored.id, fields: this.changes(values), given: givenOf(values) };
    }
    for (const column of ['name', 'business_application', 'middleware_application', 'trigger_type', 'integration_pattern', 'data_format'] as const) this.required(column);
    if (legType !== 'extract' && legType !== 'load') refuse('INTERFACE_FILE_VALUE_INVALID', 'leg_type', 'A definition extracts or loads.', { value: this.required('leg_type') });
    return { id: null, key: label ?? `${key(name)}:${legType}:${business}:${middleware}`,
      given: { ...givenOf(values), leg_type: legType, business_application: business, middleware_application: middleware } };
  }

  private legRow(): Classified {
    const iface = this.reference('interface', 'interface', this.required('interface'));
    const legType = this.required('leg_type');
    if (!LEG_TYPES.includes(legType)) refuse('INTERFACE_FILE_VALUE_INVALID', 'leg_type', `"${legType}" is not a leg type.`, { value: legType });
    const { label, stored: byId } = this.own(this.state.legs);
    if (label) refuse('INTERFACE_FILE_VALUE_INVALID', 'ref', 'A leg is named by its interface and its type.', { value: label });
    if (byId && (byId.interface_id !== iface || byId.leg_type !== legType)) refuse('INTERFACE_FILE_REF_MISMATCH', 'ref', 'This leg belongs to another interface or has another type.');
    const stored = byId ?? this.pick(this.state.legs.filter((leg) => leg.interface_id === iface && leg.leg_type === legType), 'leg_type', legType, (leg) => leg.id);
    const definition = this.resolved('definition', (text) => this.reference('definition', 'definition', text));
    if (stored && definition !== undefined && definition !== stored.shared_leg_id) {
      refuse('INTERFACE_FILE_OWNER_CHANGED', 'definition', 'Sharing a leg, or making it private again, is done on the interface screen.');
    }
    const values = LEG_VALUES.map((column): Field => [column, stored?.[column], this.next(column), column === 'job_name']);
    const shared = stored ? stored.shared_leg_id : definition;
    const given = values.find(([, , next]) => next !== undefined);
    if (shared && given) refuse('INTERFACE_FILE_SHARED_VALUE', given[0], 'A shared leg reads this value on its definition.');
    const ref = this.written('interface', 'leg_type', 'ref');
    const of = { interface: iface, leg_type: legType, definition: shared ?? null };
    if (stored) return { id: stored.id, ref, key: stored.id, fields: this.changes(values), given: givenOf(values), of };
    if (!definition) for (const column of ['trigger_type', 'integration_pattern', 'data_format'] as const) this.required(column);
    return { id: null, ref, key: `${iface}:${legType}`, given: givenOf(values), of,
      register: (handle) => this.newLegs.push({ handle, iface, legType, definition: definition ?? null }) };
  }

  private configurationRow(): Classified {
    const { label, stored: byId } = this.own(this.state.configurations);
    const definition = this.resolved('definition', (text) => this.reference('definition', 'definition', text), false);
    const [source, target] = [this.deployment('source_deployment'), this.deployment('target_deployment')];
    if (byId && definition !== undefined && definition !== byId.shared_leg_id) refuse('INTERFACE_FILE_OWNER_CHANGED', 'definition', 'A configuration keeps its definition.');
    const stored = byId ?? this.pick(definition && source && target ? this.state.configurations.filter((c) => c.shared_leg_id === definition
      && c.source_instance_id === source && c.target_instance_id === target) : [], 'ref', this.row.cells.definition?.trim() ?? '', (c) => c.id);
    const pair = this.ends(pairOf(stored), source, target);
    const register = (handle: string) => { this.pairs.set(handle, { ...pair, definition: stored?.shared_leg_id ?? definition! }); };
    const all: Field[] = [['source_deployment', stored?.source_instance_id, source], ['target_deployment', stored?.target_instance_id, target], ...this.technical(stored)];
    const fields = this.changes(all);
    const of = { definition: stored?.shared_leg_id ?? definition ?? null };
    if (stored) return { id: stored.id, matched: !byId, key: stored.id, fields, register, given: givenOf(all), of };
    for (const column of ['definition', 'source_deployment', 'target_deployment'] as const) this.required(column);
    return { id: null, key: label ?? `${definition}:${source}:${target}`, register, given: givenOf(all), of };
  }

  private instanceRow(): Classified {
    const { label, stored: byId } = this.own(this.state.instances);
    const iface = this.resolved('interface', (text) => this.reference('interface', 'interface', text), false);
    const [env, name] = [this.value('environment'), this.next('name')];
    if (byId) {
      this.keep('INTERFACE_FILE_REF_MISMATCH', 'interface', byId.interface_id, iface);
      this.keep('INTERFACE_FILE_ATTACHMENT_CHANGED', 'environment', byId.environment, env);
    }
    const stored = byId ?? this.pick(iface && env ? this.state.instances.filter((p) => p.interface_id === iface && p.environment === env
      && key(p.name) === key(name)) : [], 'ref', name ?? env ?? '', (p) => p.id);
    const all: Field[] = [['name', stored?.name, name, true], ['lifecycle', stored?.lifecycle, this.value('lifecycle')],
      ['companies', stored?.company_ids, this.resolved('companies', (text) => readDesignationList('company', text).map((d) => this.company('companies', d, text))), true]];
    const fields = this.changes(all);
    if (stored) return { id: stored.id, name: stored.name, matched: !byId, key: stored.id, fields, given: givenOf(all), of: { interface: stored.interface_id } };
    this.required('interface');
    const environment = this.required('environment');
    if (!ENVIRONMENTS.some((known) => known === environment)) refuse('INTERFACE_FILE_VALUE_INVALID', 'environment', `"${environment}" is not an environment.`, { value: environment });
    return { id: null, key: label ?? `${iface}:${env}:${key(name)}`, given: { ...givenOf(all), environment }, of: { interface: iface! },
      register: (handle) => this.newInstances.push({ handle, iface: iface!, env: env! }) };
  }

  private usageRow(): Classified {
    const legType = this.required('leg_type');
    const iface = this.resolved('interface', (text) => this.reference('interface', 'interface', text), false);
    const config = this.resolved('configuration', (text) => this.reference('configuration', 'configuration', text));
    const [source, target, env] = [this.deployment('source_deployment'), this.deployment('target_deployment'), this.value('environment')];
    const instanceText = this.value('instance');
    let instance: { handle: string; iface: string; env: string };
    let creates: Classified['creates'];
    let takes: string | undefined;
    if (instanceText) {
      const handle = this.reference('instance', 'instance', instanceText);
      instance = { handle, ...this.instanceOf(handle) };
      this.keep('INTERFACE_FILE_REF_MISMATCH', 'interface', instance.iface, iface);
      this.keep('INTERFACE_FILE_REF_MISMATCH', 'environment', instance.env, env);
    } else {
      // No instance: the interface's only one in the environment of both deployments (none: the usage creates it).
      if (!iface) this.required('instance');
      if (env && !ENVIRONMENTS.some((known) => known === env)) refuse('INTERFACE_FILE_VALUE_INVALID', 'environment', `"${env}" is not an environment.`, { value: env });
      const pair = (config ? this.configuration(config) : undefined) ?? { source, target };
      const [a, b] = [pair.source, pair.target].map((id) => this.state.deployments.find((d) => d.id === id)?.environment);
      const attachment = env ?? (a && a === b ? a : refuse('INTERFACE_FILE_ATTACHMENT_REQUIRED', 'instance', 'The deployments are in two environments: name the instance.'));
      const found = [...this.state.instances.filter((p) => p.interface_id === iface && p.environment === attachment).map((p) => p.id),
        ...this.newInstances.filter((p) => p.iface === iface && p.env === attachment).map((p) => p.handle)];
      if (found.length > 1) refuse('INTERFACE_FILE_AMBIGUOUS', 'instance', `The interface has ${found.length} instances in ${attachment}: name one.`, { value: attachment, candidates: found.map((handle) => this.nameOf(handle)).join(', ') });
      instance = { handle: found[0] ?? `auto:${iface}:${attachment}`, iface: iface!, env: attachment };
      if (!found.length) creates = { handle: instance.handle, iface: this.row.cells.interface!.trim(), env: attachment };
      else if (!found[0].startsWith('new:')) takes = found[0];
    }
    const leg = this.legsOf(instance.iface, legType);
    const stored = this.state.usages.find((u) => u.interface_instance_id === instance.handle && u.interface_leg_id === leg.handle);
    if (stored && config !== undefined && config !== stored.shared_config_id) {
      refuse('INTERFACE_FILE_OWNER_CHANGED', 'configuration', 'Sharing a usage, or making it private again, is done on the interface screen.');
    }
    const shared = stored ? stored.shared_config_id : config;
    const values = this.technical(stored);
    const given = values.find(([, , next]) => next !== undefined);
    if (shared && given) refuse('INTERFACE_FILE_SHARED_VALUE', given[0], 'A shared usage reads this value on its configuration.');
    const expected = shared ? this.configuration(shared) : undefined;
    if (!stored && expected && expected.definition !== leg.definition) {
      refuse('INTERFACE_FILE_CONFIGURATION_MISMATCH', 'configuration', 'This configuration belongs to another definition than the leg.');
    }
    for (const [column, id, want] of [['source_deployment', source, expected?.source], ['target_deployment', target, expected?.target]] as const) {
      if (expected && id !== undefined && id !== want) refuse('INTERFACE_FILE_CONFIGURATION_MISMATCH', column, 'The deployments of a shared usage are those of its configuration.');
    }
    this.ends(expected ?? pairOf(stored), source, target);
    const register = (handle: string) => { this.newUsages.set(`${instance.handle}|${leg.handle}`, { handle, shared: !!shared }); };
    const ref = this.written('interface', 'instance', 'leg_type');
    const all: Field[] = [['source_deployment', stored?.source_instance_id, source], ['target_deployment', stored?.target_instance_id, target], ...values];
    const of = { instance: instance.handle, interface: instance.iface, environment: instance.env, leg: leg.handle, configuration: shared ?? null };
    if (stored) return { id: stored.id, ref, takes, key: stored.id, register, fields: this.changes(all), given: givenOf(all), of };
    if (!shared) for (const column of ['source_deployment', 'target_deployment'] as const) this.required(column);
    return { id: null, ref, takes, creates, key: `${instance.handle}|${leg.handle}`, register, given: givenOf(all), of };
  }

  private linkRow(): Classified {
    if (!this.state.linksReadable) refuse('INTERFACE_FILE_LINK_RIGHT_REQUIRED', undefined, 'Network links need the Infrastructure read right.');
    const text = this.required('connection');
    const read = readDesignation('connection', text);
    if (!read || !('number' in read)) refuse('INTERFACE_FILE_VALUE_INVALID', 'connection', `Write a connection by its reference (CONN-n): "${text}".`, { value: text });
    const connection = this.state.connections.find((c) => c.reference === `CONN-${read.number}`)?.id ?? this.notFound('connection', text);
    const config = this.resolved('configuration', (cell) => this.reference('configuration', 'configuration', cell), false);
    let owner: string;
    let iface: string | null = null;
    let stored: InterfaceFileState['links'][number] | undefined;
    if (config) {
      if (this.value('instance')) refuse('INTERFACE_FILE_VALUE_INVALID', 'instance', 'A link names its configuration or its usage, not both.');
      owner = config;
      stored = this.state.links.find((link) => link.shared_config_id === config && link.connection_id === connection);
    } else {
      const instance = this.reference('instance', 'instance', this.required('instance'));
      const of = this.instanceOf(instance);
      iface = of.iface;
      this.keep('INTERFACE_FILE_REF_MISMATCH', 'interface', of.iface, this.resolved('interface', (cell) => this.reference('interface', 'interface', cell), false));
      const leg = this.legsOf(of.iface, this.required('leg_type'));
      const storedUsage = this.state.usages.find((u) => u.interface_instance_id === instance && u.interface_leg_id === leg.handle);
      const usage = storedUsage ? { handle: storedUsage.id, shared: !!storedUsage.shared_config_id } : this.newUsages.get(`${instance}|${leg.handle}`) ?? this.notFound('leg_type', this.required('leg_type'));
      if (usage.shared) refuse('INTERFACE_FILE_OWNER_CHANGED', 'configuration', 'A shared usage keeps its links on its configuration.');
      owner = usage.handle;
      stored = this.state.links.find((link) => link.interface_binding_id === owner && link.connection_id === connection);
    }
    const notes: Field[] = [['notes', stored?.notes, this.next('notes'), true]];
    // No write changes the note of a stored link.
    if (stored && this.changes(notes).length) refuse('INTERFACE_FILE_LINK_NOTES_FIXED', 'notes', 'The note of a network link cannot change through the file.');
    const ref = this.written('configuration', 'interface', 'instance', 'leg_type', 'connection');
    const of = { owner, connection, configuration: config ?? null, interface: iface };
    return stored ? { id: stored.id, ref, key: stored.id, of } : { id: null, ref, key: `${owner}|${connection}`, given: givenOf(notes), of };
  }
}
