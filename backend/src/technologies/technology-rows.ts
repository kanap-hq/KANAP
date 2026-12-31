import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuditService, AuditSourceOptions } from '../audit/audit.service';
import { parseItemNumber } from '../common/parse-item-number';
import { UUID_RE } from '../common/relations/relation-target';
import { vulnerabilityAlertsSql } from '../vulnerabilities/vulnerability-alerts';
import { everyKind, RECORD_KINDS, kindAnd, softwareMoved, softwareNumberOf, softwareReference, type SoftwareKind } from './software-kind';
import { matchVersionLabel } from './version-label-match';

export { UUID_RE };

/**
 * Shared reads and input checks of the technologies module: the row of a technology or of a utility by
 * id or reference (TEC-n, UTI-n) under the tenant, its row lock, and the resolution of a version label.
 */

export type TechnologyRow = {
  id: string;
  tenant_id: string;
  item_number: number;
  /** A technology, a utility, or the software of an application (`software-kind.ts`). */
  kind: SoftwareKind;
  name: string;
  editor: string | null;
  family: string;
  /** Code of the tenant's "Hosting types" catalog (lot H1, `hosting-type.ts`). */
  hosting_type: string;
  lifecycle: string;
  description: string | null;
  notes: string | null;
  support_notes: string | null;
  catalog_key: string | null;
  cpe_products: string[];
  /** Vendor and product names the technology declares for CVE.org, each with an optional version. */
  cve_names: Array<{ vendor: string; product: string; version?: string | null }>;
  replaced_by_id: string | null;
  cyber_criticality: string | null;
  recovery_wave: string | null;
  rto_minutes: number | null;
  rpo_minutes: number | null;
  /** Code of the tenant's "Administration zones" catalog (lot A1a), null when not placed. */
  admin_zone: string | null;
  /** Whether this technology raises vulnerability alerts. Versions without their own setting follow it. */
  vulnerability_alerts: boolean;
  /** A person set `vulnerability_alerts`: an operating system's default gives way to its exact version, a chosen "no" does not. */
  vulnerability_alerts_chosen: boolean;
  created_at: Date;
  updated_at: Date;
};

export type TechnologyVersionRow = {
  id: string;
  technology_id: string;
  label: string;
  cpe_version: string | null;
  build_prefixes: string[];
  standard_support_end: string | null;
  extended_support_end: string | null;
  notes: string | null;
  catalog_key: string | null;
  /** null: follows the technology. true or false: an exception for this version. */
  vulnerability_alerts: boolean | null;
  /** The setting that applies: the version's exception, or the technology's setting. */
  vulnerability_alerts_effective: boolean;
};

export const TECHNOLOGY_COLUMNS = `t.id, t.tenant_id, t.item_number, t.kind, t.name, t.editor, t.family, t.hosting_type, t.lifecycle, t.description, t.notes,
  t.support_notes, t.catalog_key, t.cpe_products, t.cve_names, t.replaced_by_id, t.cyber_criticality, t.recovery_wave, t.rto_minutes, t.rpo_minutes,
  t.admin_zone, t.vulnerability_alerts, t.vulnerability_alerts_chosen, t.created_at, t.updated_at`;

/** Needs the technology joined as `t` (`vulnerability_alerts_effective` follows it). */
export const VERSION_COLUMNS = `v.id, v.technology_id, v.label, v.cpe_version, v.build_prefixes,
  to_char(v.standard_support_end, 'YYYY-MM-DD') AS standard_support_end,
  to_char(v.extended_support_end, 'YYYY-MM-DD') AS extended_support_end, v.notes, v.catalog_key,
  v.vulnerability_alerts, ${vulnerabilityAlertsSql('v', 't')} AS vulnerability_alerts_effective`;

export function technologyReference(itemNumber: number | null | undefined): string | null {
  return itemNumber == null ? null : `TEC-${itemNumber}`;
}

export function technologyNotFound(): NotFoundException {
  return new NotFoundException('Technology not found');
}

/** The technology `idOrRef` (uuid or TEC-n) of the tenant, or a 404. `lock`: FOR NO KEY UPDATE. */
export function readTechnology(mg: EntityManager, tenantId: string, idOrRef: string, lock = false): Promise<TechnologyRow> {
  return readSoftware(mg, tenantId, idOrRef, ['technology'], lock);
}

/**
 * The row `idOrRef` of the tenant, of one of these kinds: a uuid, `TEC-n` or `UTI-n`, whichever its
 * kind is today, since it keeps its number. A 404 otherwise, which says where the record is when the
 * row is of another kind (`softwareMoved`). The software of an application answers to a number only
 * when it had a record once (`former_reference`): nobody was ever shown the others.
 */
export async function readSoftware(mg: EntityManager, tenantId: string, idOrRef: string, kinds: readonly SoftwareKind[], lock = false): Promise<TechnologyRow> {
  const raw = String(idOrRef || '').trim();
  const number = softwareNumberOf(raw);
  const by = UUID_RE.test(raw) ? 't.id = $2' : number && parseItemNumber(number) != null ? `t.item_number = $2 AND ((true${kindAnd('t', RECORD_KINDS)}) OR t.former_reference IS NOT NULL)` : null;
  const missing = kinds.includes('technology') ? 'Technology not found' : kinds.includes('utility') ? 'Utility not found' : 'Software not found';
  if (!by) throw new NotFoundException(missing);
  const rows: TechnologyRow[] = await mg.query(
    `SELECT ${TECHNOLOGY_COLUMNS} FROM technologies t WHERE t.tenant_id = $1 AND ${by}${everyKind('the kind it has is what the answer says')}${lock ? ' FOR NO KEY UPDATE' : ''}`,
    [tenantId, number ? parseItemNumber(number) : raw.toLowerCase()],
  );
  const row = rows[0];
  if (!row) throw new NotFoundException(missing);
  if (kinds.includes(row.kind)) return row;
  throw softwareMoved(missing, { kind: row.kind, reference: await recordReference(mg, tenantId, row) });
}

/**
 * The 404 of an application that is now a technology or a utility (`APP-26`), or the software of
 * another application, which says where it went; null when no software was ever it.
 */
export async function applicationMoved(mg: EntityManager, tenantId: string, reference: string): Promise<NotFoundException | null> {
  const [row]: Array<Pick<TechnologyRow, 'id' | 'kind' | 'item_number'>> = await mg.query(
    `SELECT id, kind, item_number FROM technologies WHERE tenant_id = $1${everyKind('the kind it has is what the answer says')} AND former_reference = upper($2) ORDER BY updated_at DESC, id LIMIT 1`,
    [tenantId, reference],
  );
  return row ? softwareMoved('Application not found', { kind: row.kind, reference: await recordReference(mg, tenantId, row) }) : null;
}

/** The reference of the record that shows a row: its own, or the application's that is this software (the first of several). */
export async function recordReference(mg: EntityManager, tenantId: string, row: Pick<TechnologyRow, 'id' | 'kind' | 'item_number'>): Promise<string | null> {
  if (row.kind !== 'application') return softwareReference(row.kind, row.item_number);
  const [application]: Array<{ reference: string | null }> = await mg.query(
    `SELECT a.sequential_id AS reference FROM application_technologies l JOIN applications a ON a.tenant_id = l.tenant_id AND a.id = l.application_id
      WHERE l.tenant_id = $1 AND l.technology_id = $2 ORDER BY l.created_at, l.id LIMIT 1`,
    [tenantId, row.id],
  );
  return application?.reference ?? null;
}

/** Trimmed text, null when blank; a 400 over `max` characters. */
export function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (text.length > max) throw new BadRequestException(`${field} is longer than ${max} characters.`);
  return text;
}

/** A calendar day YYYY-MM-DD, null when blank; a 400 otherwise. `2028-02-30` is refused. */
export function optionalDay(value: unknown, field: string): string | null {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const text = String(value).trim().slice(0, 10);
  if (!isCalendarDay(text)) {
    throw new BadRequestException(`${field} must be a date (YYYY-MM-DD).`);
  }
  return text;
}

/** Whether `text` is a day the calendar has: the round trip catches 2028-02-30. */
export function isCalendarDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
}

/** A list of short texts, trimmed, deduplicated without case; a 400 on a malformed one. */
export function textList(value: unknown, field: string, pattern: RegExp, max = 50): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new BadRequestException(`${field} must be a list.`);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const text = String(item ?? '').trim().toLowerCase();
    if (!text) continue;
    if (!pattern.test(text)) throw new BadRequestException(`Invalid ${field}: ${text}`);
    if (seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  if (out.length > max) throw new BadRequestException(`${field} holds more than ${max} values.`);
  return out;
}

/**
 * A CPE product prefix `part:vendor:product` (part a, o or h), as NVD names it, punctuation
 * escaped with a backslash as in its CPE names (`a:veeam:veeam_backup_\&_replication`).
 */
export const CPE_PRODUCT_RE = /^[aoh]:(?:[a-z0-9._\-~%!]|\\[^a-z0-9\s]){1,100}:(?:[a-z0-9._\-~%!]|\\[^a-z0-9\s]){1,100}$/;
/** A build prefix (`15.0`) an agent's raw version starts with. */
export const BUILD_PREFIX_RE = /^[0-9a-z][0-9a-z._\-]{0,49}$/;

/**
 * The audit of a version created on the way by a link write: the service that writes the audit
 * row, whose user it belongs to, and the source (the screen leaves it out, Plaid names its
 * preview). A version created by a screen is audited as before.
 */
export type VersionAuditOptions = {
  service: AuditService;
  userId?: string | null;
  audit?: AuditSourceOptions;
};

/**
 * The version of `technologyId` a label names (compared without case, trimmed), else the only
 * version a prefix rule finds (`matchVersionLabel`, lot I3 of 26.11.9: `22.04` finds `22.04 LTS`):
 * its id, created as written when nothing answers and `create` is set (null otherwise).
 * `prefix: false` (a match the person undid) keeps the equality alone. Shared by the pickers, the
 * CSV, the assistant and an agent: they all write a label. The unique index on lower(label) makes a
 * concurrent creation of the same label land once (the second insert does nothing and reads the
 * first). A creation writes its own audit row, `recordId` the technology, as the Versions tab does.
 */
export async function resolveVersionLabel(
  mg: EntityManager,
  tenantId: string,
  technologyId: string,
  label: string,
  opts: { create: boolean; audit?: VersionAuditOptions; prefix?: boolean },
): Promise<{ id: string; created: boolean } | null> {
  const text = optionalText(label, 'Version', 100);
  if (!text) return null;
  const versions: Array<{ id: string; label: string }> = await mg.query(
    `SELECT id, label FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2 ORDER BY lower(label), id`,
    [tenantId, technologyId],
  );
  const found = matchVersionLabel(versions, text, { prefix: opts.prefix !== false });
  if (found.kind !== 'none') return { id: found.row.id, created: false };
  if (!opts.create) return null;
  const inserted: Array<{ id: string }> = await mg.query(
    `INSERT INTO technology_versions (tenant_id, technology_id, label) VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, technology_id, lower(label)) DO NOTHING RETURNING id`,
    [tenantId, technologyId, text],
  );
  if (inserted[0]) {
    if (opts.audit) {
      await opts.audit.service.log({
        table: 'technology_versions',
        recordId: technologyId,
        action: 'create',
        before: null,
        after: { id: inserted[0].id, technology_id: technologyId, label: text },
        userId: opts.audit.userId ?? null,
        ...(opts.audit.audit ? { source: opts.audit.audit.source, sourceRef: opts.audit.audit.sourceRef ?? null } : {}),
      }, { manager: mg });
    }
    return { id: inserted[0].id, created: true };
  }
  const again: Array<{ id: string }> = await mg.query(
    `SELECT id FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2 AND lower(label) = lower($3)`,
    [tenantId, technologyId, text],
  );
  return again[0] ? { id: again[0].id, created: false } : null;
}

/**
 * The version a link names: `technology_version_id` (a version of this technology, 400 otherwise),
 * else `version_label` resolved and created when missing, else null (unknown). With
 * `version_label_as_written` (an import whose match the person undid, or that announced the version
 * as created), the label is found case aside only, never by a prefix.
 */
export async function versionOfInput(
  mg: EntityManager,
  tenantId: string,
  technologyId: string,
  body: { technology_version_id?: unknown; version_label?: unknown; version_label_as_written?: unknown },
  audit?: VersionAuditOptions,
): Promise<string | null> {
  const rawId = body.technology_version_id;
  if (rawId !== undefined && rawId !== null && String(rawId).trim() !== '') {
    const id = String(rawId).trim().toLowerCase();
    if (!UUID_RE.test(id)) throw new BadRequestException('Version not found.');
    const rows = await mg.query(
      `SELECT 1 FROM technology_versions WHERE tenant_id = $1 AND technology_id = $2 AND id = $3`,
      [tenantId, technologyId, id],
    );
    if (rows.length === 0) throw new BadRequestException('Version not found.');
    return id;
  }
  if (body.version_label !== undefined && body.version_label !== null && String(body.version_label).trim() !== '') {
    return (await resolveVersionLabel(mg, tenantId, technologyId, String(body.version_label), {
      create: true, audit, prefix: body.version_label_as_written !== true,
    }))?.id ?? null;
  }
  return null;
}

export function requireManager(mg: EntityManager | undefined): EntityManager {
  if (!mg) throw new BadRequestException('Tenant context is not available');
  return mg;
}
