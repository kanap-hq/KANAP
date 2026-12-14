import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditLog } from './audit.entity';
import { resolveAuditParent, type AuditParent } from './audit-parent-rules';
import { dateHistoryRecords, unchangedAuditUpdate, type AuditedRow } from './record-dating';

export type AuditSourceOptions = {
  source?: 'user' | 'system' | 'webhook' | string;
  sourceRef?: string | null;
};

/** Keys never written to `before_json` / `after_json`, at any depth and for every table. */
export const AUDIT_OMITTED_KEYS: ReadonlySet<string> = new Set(['password_hash', 'mfa_secret']);

/**
 * A copy of `value` without the omitted keys, at any depth of plain objects and arrays. Values
 * that serialize themselves (dates and anything else with `toJSON`) and primitives are kept as
 * they are; the input is never modified. A value that contains none of the keys is returned
 * as is.
 */
export function omitAuditSecrets<T>(value: T): T {
  return strip(value, new WeakMap()) as T;
}

function strip(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (typeof (value as { toJSON?: unknown }).toJSON === 'function') return value;
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    let changed = false;
    for (const item of value) {
      const next = strip(item, seen);
      if (next !== item) changed = true;
      copy.push(next);
    }
    if (changed) return copy;
    seen.set(value, value);
    return value;
  }
  const copy: Record<string, unknown> = {};
  seen.set(value, copy);
  let changed = false;
  for (const [key, item] of Object.entries(value)) {
    if (AUDIT_OMITTED_KEYS.has(key)) {
      changed = true;
      continue;
    }
    const next = strip(item, seen);
    if (next !== item) changed = true;
    copy[key] = next;
  }
  if (changed) return copy;
  seen.set(value, value);
  return value;
}

export type AuditEntry = {
  table: string;
  recordId?: string | null;
  action: string;
  before?: any | null;
  after?: any | null;
  userId?: string | null;
  source?: 'user' | 'system' | 'webhook' | string;
  sourceRef?: string | null;
  /** The record this row belongs to, when the caller knows it (the label rules otherwise). */
  parent?: AuditParent | null;
};

/**
 * Whether the entry is an update that changes nothing once its secrets are left out
 * (`unchangedAuditUpdate`, shared with the dating): a record saved with the values it had. A
 * writer whose only change is a secret it never writes says so in its `after` (`password_changed`,
 * `<secret>_replaced`), which keeps the row.
 */
export function unchangedAuditEntry(params: Pick<AuditEntry, 'action' | 'before' | 'after'>): boolean {
  return unchangedAuditUpdate({
    action: params.action,
    before: omitAuditSecrets(params.before ?? null),
    after: omitAuditSecrets(params.after ?? null),
  });
}

/**
 * Writes one `audit_log` row with `manager`, whose transaction carries the tenant
 * (`app.current_tenant`, the default of `tenant_id`). `AuditService.log` and the security
 * events (security-events.service.ts, export-events.interceptor.ts, writeImportEvent) write
 * through here. The record whose history shows the row takes its modification date, with the same
 * manager (`record-dating.ts`). Returns the new row's id, or null with nothing written nor dated
 * for an update that changes nothing (`unchangedAuditEntry`).
 */
export async function writeAuditLog(manager: EntityManager, params: AuditEntry): Promise<string | null> {
  if (unchangedAuditEntry(params)) return null;
  const row = await auditLogRow(manager, params);
  const result = await manager.getRepository(AuditLog).insert(row);
  // The record whose history shows the row takes its date, in the same transaction.
  await dateHistoryRecords(manager, [datedRow(row)]);
  const id = result?.identifiers?.[0]?.id;
  return typeof id === 'string' ? id : null;
}

/** Rows per INSERT of `writeAuditLogs`: well below PostgreSQL's limit on the parameters of one statement. */
const AUDIT_LOG_BATCH = 500;

/**
 * Writes one `audit_log` row per entry, as `writeAuditLog` does, in one INSERT per
 * `AUDIT_LOG_BATCH` entries: a change made to many records at once (every account of a
 * workspace) writes their history without one statement per record. A label with a parent rule
 * still looks its parent up for each entry. An update that changes nothing is not written.
 */
export async function writeAuditLogs(manager: EntityManager, entries: AuditEntry[]): Promise<void> {
  const rows = [];
  // An update that changes nothing is left out, as `writeAuditLog` leaves it.
  for (const entry of entries) if (!unchangedAuditEntry(entry)) rows.push(await auditLogRow(manager, entry));
  if (rows.length === 0) return;
  for (let i = 0; i < rows.length; i += AUDIT_LOG_BATCH) {
    await manager.getRepository(AuditLog).insert(rows.slice(i, i + AUDIT_LOG_BATCH));
  }
  // One dating statement per table for the whole batch (`record-dating.ts`).
  await dateHistoryRecords(manager, rows.map(datedRow));
}

/** An `audit_log` row as `dateHistoryRecords` reads it. */
function datedRow(row: any): AuditedRow {
  return {
    table: row.table_name,
    recordId: row.record_id,
    action: row.action,
    before: row.before_json,
    after: row.after_json,
    parent: row.parent_table && row.parent_id ? { table: row.parent_table, id: row.parent_id } : null,
  };
}

async function auditLogRow(manager: EntityManager, params: AuditEntry): Promise<any> {
  // One rule per audit label (`audit-parent-rules.ts`); an explicit `parent` wins. A label without
  // a rule (a line, a contract, a security event) keeps both columns NULL.
  const parent = await resolveAuditParent(manager, params);
  return {
    table_name: params.table,
    record_id: params.recordId ?? null,
    action: params.action,
    before_json: omitAuditSecrets(params.before ?? null),
    after_json: omitAuditSecrets(params.after ?? null),
    user_id: params.userId ?? null,
    source: params.source ?? (params.userId ? 'user' : 'system'),
    source_ref: params.sourceRef ?? null,
    parent_table: parent?.table ?? null,
    parent_id: parent?.id ?? null,
    // The moment of the write, not the start of its transaction (`now()`): a write that waited
    // for a row lock is stamped after the one it waited for, so a record's history follows the
    // order its changes were committed in (plan planning/perf-scale, lot 3B).
    created_at: () => 'clock_timestamp()',
  };
}

@Injectable()
export class AuditService {
  constructor(@InjectRepository(AuditLog) private readonly repo: Repository<AuditLog>) {}

  /** The same audit and record dating for all the effects of one change, in the caller's transaction. */
  async logMany(entries: AuditEntry[], opts: { manager: EntityManager }) {
    await writeAuditLogs(opts.manager, entries);
  }

  /**
   * `restored`: a budget column put back to the values its screen opened with (`spend/budget-column-restore.ts`).
   * Pass the request's `manager`: without it the row is written on the pool, outside the tenant's
   * transaction, where a version label finds no line (parent NULL) and `tenant_id` has no default.
   */
  async log(params: AuditEntry & { action: 'create' | 'update' | 'disable' | 'delete' | 'restored' }, opts?: { manager?: EntityManager }) {
    await writeAuditLog(opts?.manager ?? this.repo.manager, params);
  }
}
