import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { assetNameKey } from '../assets/asset-rules';
import { ENVIRONMENTS } from '../assets/services/assets-base.service';
import { writeAuditLogs } from '../audit/audit.service';
import { moduleRightRequired } from '../auth/module-right-required';
import { escapeLikePattern } from '../common/ag-grid-filtering';
import { resolveOfferedCatalogCode } from '../it-ops-settings/catalog-resolve';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { TechnologyCatalogService } from '../technologies/catalog/technology-catalog.service';
import { OperatingSystemService } from '../technologies/operating-system.service';
import { kindAnd, RECORD_KINDS, softwareReference, type RecordKind } from '../technologies/software-kind';
import { UUID_RE } from '../technologies/technology-rows';
import { cveListEnabled } from '../vulnerabilities/cve-list-feed.service';
import { CveNamesService } from '../vulnerabilities/cve-names.service';
import type { ProductName } from '../vulnerabilities/cve-product-name';
import { cveNameKey } from '../vulnerabilities/cve-record';
import { exploitedSql } from '../vulnerabilities/vulnerability-reach-counts';
import { DIFFERENCE_ANSWERS, withAnswers, type DeploymentChoice } from './difference-answers';
import { newServerDefaults, onSite, type NewServerProposal } from './new-server';
import { isWithin, placeAndAbove, placeKey, sitesOf, type NewSite, type Site, type SiteAnswer, type SiteFound } from './server-places';
import { GlpiInventoryConfigService } from './glpi/glpi-inventory-config.service';
import { foldKey } from '../common/name-matching';
import { applicationsNamed, type ApplicationRights, type NamedApplication } from './inventory-applications';
import { netboxReadSql } from './glpi/glpi-hold';
import { InventoryApplyService, PROPOSED_PLACE, type DeploymentChoices, type Difference, type Placement, type ServerUpdate } from './inventory-apply.service';
import { InventoryKadService } from './inventory-kad.service';
import { lockInventory } from './inventory-memory';
import { filledNumbers, isVersionName, LEFT_UTILITY, LET_GO, operatingSystemOf, pendingSql, TRACKED } from './inventory-plan';
import { auditedServer, auditedSoftware, decidedProducts, InventoryReadingService, targetColumns, writeSoftware, type Proposal, type Suggestion } from './inventory-reading.service';
import {
  boundedText, INVENTORY_LIMITS, INVENTORY_DECIDERS, INVENTORY_LINK_SOURCE, INVENTORY_REPORT_TABLE, INVENTORY_SOURCES, INVENTORY_STATES, NEW_UTILITY, SERVER_REASONS, SOFTWARE_REASONS, SOFTWARE_TYPES, type InventoryDecider, type InventoryOpts, type InventorySource, type SoftwareProduct, type SoftwareTarget, type SoftwareType,
} from './inventory.types';
import { withoutNestedLoops } from './inventory-statement';
import { usableSerial, type ObservedHost } from './server-recognition';
import { shownPublisher } from './software-name';
import { typeRuleFor } from './software-rules';
import { alignProducts, asKind, createdKind, factsOf, productOf, targetKey, type CandidateFacts } from './software-recognition';
import { readVulnerabilitySettings } from '../vulnerabilities/vulnerability-settings.service';

const LIMIT = 50;
const LIMIT_MAX = 200;
const DECIDE_MAX = 500;
const VERSIONS_SHOWN = 5;
const PLATFORMS_SHOWN = 5;
const SERVERS_NAMED = 3;
const HISTORY = 50;

/** A machine that has its record, or gets one on Apply; the others are to decide. */
const PLACED = `(h.state = 'linked' AND a.id IS NOT NULL OR h.state = 'ambiguous' AND (h.proposal->>'action' = 'create' OR h.proposal->>'action' = 'link' AND a.id IS NOT NULL))`;
/** An installation Apply has something to write for: not written yet, or whose exact number it fills on the link of somebody else (`numbersToFill`). */
const toWriteSql = (i: string, fills: string): string => `(${pendingSql(i)} OR ${i}.id = ANY(${fills}::uuid[]))`;
/**
 * The software of the machines that count, neither set aside nor missing: how many machines, how many
 * installations are not written (`fills`: those Apply would only write the exact number of), how many machines to decide hold them back, and how many of these Apply would write now: on a machine that has its
 * record or gets one, and for an application, with the only deployment of the environment or already there.
 */
const seenSql = (fills: string): string => `SELECT i.software_id, count(DISTINCT i.host_id)::int AS servers, count(*) FILTER (WHERE ${toWriteSql('i', fills)})::int AS pending,
         count(*) FILTER (WHERE i.link_id IS NOT NULL OR i.assignment_id IS NOT NULL)::int AS written,
         count(DISTINCT i.host_id) FILTER (WHERE ${toWriteSql('i', fills)} AND ${PLACED} IS NOT TRUE)::int AS servers_to_decide,
         count(*) FILTER (WHERE ${toWriteSql('i', fills)} AND ${PLACED}
           AND (p.id IS NULL
             OR EXISTS (SELECT 1 FROM app_asset_assignments aa WHERE aa.tenant_id = i.tenant_id AND aa.asset_id = a.id
                          AND aa.app_instance_id IN (SELECT d.id FROM app_instances d WHERE d.tenant_id = i.tenant_id AND d.application_id = p.application_id))
             OR (SELECT count(*) FROM app_instances d WHERE d.tenant_id = i.tenant_id AND d.application_id = p.application_id AND d.status = 'enabled' AND d.lifecycle <> 'retired'
                    AND d.environment = COALESCE(a.environment, h.proposal->'asset'->>'environment')) = 1))::int AS writable
    FROM inventory_installations i
    JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id AND h.state IN ('ambiguous', 'linked') AND ($2::text IS NULL OR h.source = $2)
    LEFT JOIN assets a ON a.tenant_id = h.tenant_id AND a.id = CASE WHEN h.state = 'linked' THEN h.asset_id WHEN h.proposal->>'action' = 'link' THEN (h.proposal->>'asset_id')::uuid END
    LEFT JOIN inventory_software p ON p.tenant_id = i.tenant_id AND p.id = i.software_id AND p.application_id IS NOT NULL
   WHERE i.tenant_id = $1 AND i.missing_since IS NULL GROUP BY i.software_id`;
/** A target deleted since is a question again, before any new reading says so. */
const LOST = `((s.target_kind = 'technology' AND s.technology_id IS NULL) OR (s.target_kind = 'application' AND s.application_id IS NULL))`;
const SOFTWARE_REASON = `CASE WHEN ${LOST} THEN 'target_deleted' WHEN ${LEFT_UTILITY} THEN 'utility' ELSE s.reason END`;
const SOFTWARE_STATE = `CASE WHEN s.state = 'set_aside' OR ${LEFT_UTILITY} THEN 'set_aside' WHEN s.state = 'to_decide' OR ${LOST} THEN 'to_decide' WHEN seen.writable > 0 THEN 'ready' ELSE 'applied' END`;
/** The group a line is read in: what it creates, or the kind of the record it has (`t`). */
const SOFTWARE_TYPE = `CASE WHEN s.target_kind IS NULL THEN NULL WHEN s.application_id IS NOT NULL OR s.target->>'kind' = 'new_application' THEN 'application' ELSE COALESCE(t.kind, s.target->>'as', 'technology') END`;
const RECORD_OF = `LEFT JOIN technologies t ON t.tenant_id = s.tenant_id AND t.id = s.technology_id${kindAnd('t', RECORD_KINDS)}`;
const SERVER_STATE = `CASE WHEN h.state = 'missing' THEN 'missing' WHEN h.state = 'ignored' THEN 'set_aside' WHEN h.state = 'linked' AND a.id IS NOT NULL THEN 'applied'
    WHEN h.state = 'ambiguous' AND (h.proposal->>'action' = 'create' OR (h.proposal->>'action' = 'link' AND a.id IS NOT NULL)) THEN 'ready' ELSE 'to_decide' END`;
/** Recognised, with nothing written yet, for want of a decision on its servers: Apply has nothing to do for it. */
const WAITING = `(${SOFTWARE_STATE} = 'applied' AND seen.written = 0 AND seen.servers_to_decide > 0)`;
/** The record a machine had, or was to take, was deleted since the last reading. */
const SERVER_REASON = `CASE WHEN ${SERVER_STATE} = 'to_decide' AND h.proposal->>'action' IS NOT NULL THEN 'asset_deleted' ELSE h.proposal->>'reason' END`;
/** Questions the rules leave on a machine that Kad never answers: linking it would merge two servers, or undo what a person did. */
const SERVER_FOR_PERSON: readonly string[] = ['record_taken', 'record_differs', 'record_retired', 'asset_deleted', 'refused'];
/** The machines of the inventories, with the record each has or would take. Netbox's have no `observed`. */
const SERVERS = `asset_external_links h
    LEFT JOIN assets a ON a.tenant_id = h.tenant_id AND a.id = CASE WHEN h.state IN ('linked', 'missing') THEN h.asset_id WHEN h.proposal->>'action' = 'link' THEN (h.proposal->>'asset_id')::uuid END
   WHERE h.tenant_id = $1 AND h.observed IS NOT NULL AND ($2::text IS NULL OR h.source = $2)`;

export type ShownTarget =
  /** `as`: what its record is, a technology or a utility. */
  | { kind: 'technology'; as: RecordKind; id: string; reference: string | null; name: string; editor: string | null }
  | (SoftwareProduct & { as: RecordKind })
  | { kind: 'new_application'; name: string; editor: string | null; product?: SoftwareProduct }
  | { kind: 'application'; id: string; reference: string | null; name: string }
  | { kind: 'application'; withheld: true };
/** What a software may be, with what the server knows of it; `choice` is what Kad answers by. */
export type ShownCandidate = Exclude<ShownTarget, { withheld: true }> & CandidateFacts & { choice: string; known_cves: number | null; known_exploited: number | null };
/** The answers to a question that are no candidate: a component, set aside, and a doubt, left to a person with what is missing. */
export const SET_ASIDE = 'set_aside';
export const ASK_PERSON = 'ask_person';
/** `suggested`, with `ask_person`: what he would answer, for the person to confirm. */
export type KadAnswer = { id: string; choice: string; why: string; suggested?: Suggestion; /** What a product nobody has a record of is: absent, what Kadratis proposes. */ type?: SoftwareType };

export type SoftwareDecision = { action: 'link'; target: Record<string, unknown> } | { action: 'accept' } | { action: 'set_aside' };
export type ServerDecision = { action: 'link'; asset_id: string } | { action: 'create'; /** Absent: what a new server is proposed with (`newServerDefaults`). */ asset?: Record<string, unknown>; /** Its site alone, the rest as proposed. */ site?: Record<string, unknown> } | { action: 'accept' } | { action: 'set_aside' };

const noteOf = (value: unknown): string | null => boundedText(value, INVENTORY_LIMITS.note);

type SoftwareRow = {
  id: string; publisher: string | null; name: string; package_format: string | null; state: string; reason: string; candidates: SoftwareTarget[]; target: SoftwareTarget | null;
  type: SoftwareType | null; suggested: Suggestion | null; decided_at: Date | null; decided_as: 'kad' | 'person' | null; decided_by_name: string | null; decision_note: string | null; for_person: boolean; servers: number; pending: number; written: number; servers_to_decide: number;
  /** The exact numbers Apply fills on the links of others. */
  fills: NumbersToFill;
};
type NumbersToFill = Array<{ id: string; host_id: string; number: string }>;
const idsToFill = (fills: ReadonlyMap<string, NumbersToFill>): string[] => Array.from(fills.values()).flatMap((rows) => rows.map(({ id }) => id));
type ServerRow = {
  id: string; source: string; external_id: string; name: string; observed: ObservedHost; proposal: Proposal; candidate_asset_ids: string[]; state: string; reason: string;
  asset_id: string | null; asset_reference: string | null; asset_name: string | null;
};
type Doubt = { id: string; note: string; suggested: Suggestion | null };
type ServerChange = { row: ServerRow; proposal: Proposal; candidates?: string[] };
export type Page<T> = { items: T[]; total: number; page: number; limit: number };

export function pageOf(query: { page?: unknown; limit?: unknown }): { page: number; limit: number } {
  const whole = (value: unknown, fallback: number) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : fallback);
  return { page: whole(query.page, 1), limit: Math.min(whole(query.limit, LIMIT), LIMIT_MAX) };
}

const oneOf = <T extends string>(value: unknown, values: readonly T[], field: string): T | null => {
  if (value == null || value === '') return null;
  if (!values.includes(value as T)) throw new BadRequestException(`${field} must be one of: ${values.join(', ')}.`);
  return value as T;
};

function idsOf(value: unknown): string[] {
  const ids = Array.isArray(value) ? Array.from(new Set(value.map(String))) : [];
  if (ids.length === 0 || ids.length > DECIDE_MAX || !ids.every((id) => UUID_RE.test(id))) throw new BadRequestException(`ids must hold 1 to ${DECIDE_MAX} identifiers.`);
  return ids;
}

/** The lists of the inventory, the decisions taken on them and their reports. */
@Injectable()
export class InventoryListsService {
  constructor(
    private readonly reading: InventoryReadingService,
    private readonly catalog: TechnologyCatalogService,
    private readonly cveNames: CveNamesService,
    private readonly itOps: ItOpsSettingsService,
    private readonly operatingSystems: OperatingSystemService,
    private readonly applying: InventoryApplyService,
    private readonly kad: InventoryKadService,
    private readonly glpiConfig: GlpiInventoryConfigService,
  ) {}

  // ==================== LISTS ====================

  /** `source`: the counts of one inventory alone. */
  async summary(opts: InventoryOpts, rights: ApplicationRights, sourceRaw?: unknown) {
    const { manager: mg, tenantId } = opts;
    const source = oneOf(sourceRaw, INVENTORY_SOURCES, 'source');
    type Count = { state: string; reason: string; count: number };
    const fills = await this.applying.numbersToFill(opts, source);
    const software = await withoutNestedLoops<Array<Count & { type: SoftwareType | null; waiting: number }>>(mg,
      `WITH seen AS (${seenSql('$3')}) SELECT ${SOFTWARE_STATE} AS state, ${SOFTWARE_REASON} AS reason, ${SOFTWARE_TYPE} AS type, count(*)::int AS count, count(*) FILTER (WHERE ${WAITING})::int AS waiting
         FROM inventory_software s JOIN seen ON seen.software_id = s.id ${RECORD_OF} WHERE s.tenant_id = $1 GROUP BY 1, 2, 3`, [tenantId, source, idsToFill(fills)],
    );
    const workstations: Array<{ os: ObservedHost['os'] | null; count: number }> = await mg.query(
      `SELECT h.observed->'os' AS os, count(*)::int AS count FROM ${SERVERS} AND ${SERVER_STATE} = 'set_aside' AND ${SERVER_REASON} = 'workstation' GROUP BY 1`, [tenantId, source],
    );
    const servers: Count[] = await mg.query(`SELECT ${SERVER_STATE} AS state, ${SERVER_REASON} AS reason, count(*)::int AS count FROM ${SERVERS} GROUP BY 1, 2`, [tenantId, source]);
    const sources = await withoutNestedLoops<Array<{ source: string; servers: number; installations: number; last_read_at: Date | null; filename: string | null; last_read: { servers: number; software: number } | null }>>(mg,
      `SELECT h.*, r.created_at AS last_read_at, r.after_json->>'filename' AS filename,
              CASE WHEN r.after_json->'counts' ? 'software' THEN jsonb_build_object('servers', r.after_json->'counts'->'servers', 'software', r.after_json->'counts'->'software') END AS last_read
         FROM (SELECT h.source, count(*)::int AS servers,
              (SELECT count(*)::int FROM inventory_installations i JOIN asset_external_links o ON o.tenant_id = i.tenant_id AND o.id = i.host_id
                WHERE i.tenant_id = $1 AND i.missing_since IS NULL AND o.source = h.source AND o.state <> 'missing') AS installations
                 FROM asset_external_links h WHERE h.tenant_id = $1 AND h.observed IS NOT NULL AND h.state <> 'missing' GROUP BY h.source) h
         LEFT JOIN LATERAL (SELECT l.created_at, l.after_json FROM audit_log l
                             WHERE l.tenant_id = $1 AND l.table_name = '${INVENTORY_REPORT_TABLE}' AND l.action = 'read' AND l.after_json->>'source' = h.source ORDER BY l.created_at DESC LIMIT 1) r ON true
        ORDER BY h.source`,
      [tenantId],
    );
    const [byKad]: Array<{ software: number; servers: number }> = await mg.query(
      `SELECT (SELECT count(*)::int FROM inventory_software s WHERE s.tenant_id = $1 AND s.decided_as = 'kad') AS software,
              (SELECT count(*)::int FROM asset_external_links h WHERE h.tenant_id = $1 AND h.observed IS NOT NULL AND h.proposal->>'by' = 'kad') AS servers`, [tenantId],
    );
    const [suggested] = await withoutNestedLoops<Array<{ software: number; servers: number }>>(mg,
      `SELECT (SELECT count(*)::int FROM inventory_software s WHERE s.tenant_id = $1 AND s.state = 'to_decide' AND s.target_kind IS NULL AND s.target IS NOT NULL
                  AND EXISTS (SELECT 1 FROM inventory_installations i JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id AND h.state IN ('ambiguous', 'linked') AND ($2::text IS NULL OR h.source = $2)
                               WHERE i.tenant_id = s.tenant_id AND i.software_id = s.id AND i.missing_since IS NULL)) AS software,
              (SELECT count(*)::int FROM asset_external_links h WHERE h.tenant_id = $1 AND h.observed IS NOT NULL AND h.state = 'ambiguous' AND h.proposal->>'action' IS NULL AND h.proposal ? 'suggested' AND ($2::text IS NULL OR h.source = $2)) AS servers`, [tenantId, source],
    );
    const counts = <T extends string>(rows: readonly Count[], states: readonly T[]) =>
      Object.fromEntries(states.map((state) => [state, rows.reduce((sum, row) => sum + (row.state === state ? row.count : 0), 0)])) as Record<T, number>;
    const asideFor = (rows: readonly Count[]): Record<string, number> => {
      const found: Record<string, number> = {};
      for (const { state, reason, count } of rows) if (state === 'set_aside') found[reason] = (found[reason] ?? 0) + count;
      return found;
    };
    const ready = software.filter(({ state }) => state === 'ready');
    const [unplaced]: Array<{ places: number; servers: number }> = await mg.query(
      `SELECT count(DISTINCT lower(h.observed->>'place'))::int AS places, count(*)::int AS servers FROM ${SERVERS} AND ${SERVER_STATE} = 'to_decide' AND ${SERVER_REASON} = 'site_unknown'`, [tenantId, source],
    );
    return {
      sources, software: counts(software, INVENTORY_STATES), servers: counts(servers, [...INVENTORY_STATES, 'missing']), places_to_decide: unplaced,
      servers_to_update: (await this.applying.updates(opts, { source })).size, records_to_complete: await this.applying.toComplete(opts, source), waiting_for_server: software.reduce((sum, { waiting }) => sum + waiting, 0),
      ready_types: Object.fromEntries(SOFTWARE_TYPES.map((type) => [type, ready.reduce((sum, row) => sum + (row.type === type ? row.count : 0), 0)])) as Record<SoftwareType, number>,
      utilities_inventoried: (await readVulnerabilitySettings(mg, tenantId)).utilities_inventoried,
      workstations: { total: workstations.reduce((sum, { count }) => sum + count, 0), systems: systemsOf(workstations) },
      set_aside_reasons: { software: asideFor(software), servers: asideFor(servers) }, decided_by_kad: byKad, suggested_by_kad: suggested,
      kad: await this.kad.state(opts, () => this.remainingForKad(opts, rights)),
    };
  }

  async listSoftware(query: Record<string, unknown>, opts: InventoryOpts, rights: ApplicationRights): Promise<Page<Awaited<ReturnType<InventoryListsService['showSoftware']>>[number]>> {
    const waiting = oneOf(query.waiting == null ? null : String(query.waiting), ['true', 'false'], 'waiting') === 'true';
    const state = oneOf(query.state, INVENTORY_STATES, 'state') ?? (waiting ? 'applied' : 'to_decide');
    const sort = oneOf(query.sort, ['vulnerabilities', 'servers', 'name'], 'sort') ?? 'vulnerabilities';
    const descending = (oneOf(query.direction, ['asc', 'desc'], 'direction') ?? (sort === 'name' ? 'asc' : 'desc')) === 'desc';
    const { page, limit } = pageOf(query);
    const rows = await this.suggestedOnly(await this.software(opts, {
      state, reason: oneOf(query.reason, SOFTWARE_REASONS, 'reason'), source: oneOf(query.source, INVENTORY_SOURCES, 'source'), q: boundedText(query.q, 100), type: oneOf(query.type, SOFTWARE_TYPES, 'type'), decidedBy: oneOf(query.decided_by, INVENTORY_DECIDERS, 'decided_by'), waiting,
    }), query, opts, rights);
    // Set aside software has no product to count for.
    const cves = sort === 'vulnerabilities' && state !== 'set_aside' ? await this.knownCves(opts, rows.flatMap((row) => leadOf(row) ?? [])) : new Map<string, CveCount>();
    const value = (row: SoftwareRow) => (sort === 'vulnerabilities' ? cvesOf(cves, leadOf(row)).known_cves ?? -1 : row.servers);
    const byName = (a: SoftwareRow, b: SoftwareRow) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : 1);
    rows.sort((a, b) => (sort === 'name' ? (descending ? byName(b, a) : byName(a, b)) : (descending ? value(b) - value(a) : value(a) - value(b)) || b.servers - a.servers || byName(a, b)));
    return { items: await this.showSoftware(rows.slice((page - 1) * limit, page * limit), opts, rights), total: rows.length, page, limit };
  }

  async softwareDetail(id: string, query: Record<string, unknown>, opts: InventoryOpts, rights: ApplicationRights) {
    const { manager: mg, tenantId } = opts;
    const [row] = UUID_RE.test(id) ? await this.software(opts, { ids: [id] }) : [];
    if (!row) throw new NotFoundException('Software not found');
    const { page, limit } = pageOf(query);
    const installations = await withoutNestedLoops<Array<{ host_id: string; name: string; asset_id: string | null; asset_reference: string | null; asset_name: string | null; environment: string | null; version: string; first_seen_at: Date; missing_since: Date | null; applied: boolean; total: number }>>(mg,
      `SELECT h.id AS host_id, h.external_name AS name, a.id AS asset_id, a.asset_reference, a.name AS asset_name, COALESCE(a.environment, h.proposal->'asset'->>'environment') AS environment, i.version, i.first_seen_at, i.missing_since,
              (i.link_id IS NOT NULL OR i.assignment_id IS NOT NULL) AND NOT ${toWriteSql('i', '$5')} AS applied, count(*) OVER ()::int AS total
         FROM inventory_installations i
         JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id
         LEFT JOIN assets a ON a.tenant_id = h.tenant_id AND a.id = h.asset_id
        WHERE i.tenant_id = $1 AND i.software_id = $2 ORDER BY lower(h.external_name), h.id, i.version LIMIT $3 OFFSET $4`,
      [tenantId, id, limit, (page - 1) * limit, row.fills.map((fill) => fill.id)],
    );
    const [shown] = await this.showSoftware([row], opts, rights);
    return {
      ...shown,
      installations: {
        items: installations.map((item) => ({
          server: { id: item.host_id, name: item.name, asset: item.asset_id ? { id: item.asset_id, reference: item.asset_reference, name: item.asset_name } : null, environment: item.environment },
          version: item.version || null, first_seen_at: item.first_seen_at, missing_since: item.missing_since, applied: item.applied,
        })),
        total: installations[0]?.total ?? 0, page, limit,
      },
      history: await this.history('inventory_software', id, opts, rights, shown.candidates_withheld > 0),
    };
  }

  async listServers(query: Record<string, unknown>, opts: InventoryOpts) {
    const source = oneOf(query.source, INVENTORY_SOURCES, 'source');
    const updates = oneOf(query.updates == null ? null : String(query.updates), ['true', 'false'], 'updates') === 'true' ? await this.applying.updates(opts, { source }) : null;
    const state = oneOf(query.state, [...INVENTORY_STATES, 'missing'] as const, 'state') ?? (updates ? 'applied' : 'to_decide');
    const sort = oneOf(query.sort, ['name', 'software'], 'sort') ?? 'name';
    const direction = oneOf(query.direction, ['asc', 'desc'], 'direction') ?? (sort === 'name' ? 'asc' : 'desc');
    const { page, limit } = pageOf(query);
    const q = boundedText(query.q, 100);
    const rows: ServerRow[] = await opts.manager.query(
      `${this.serversSql()} AND ($3::text IS NULL OR ${SERVER_STATE} = $3) AND ($4::text IS NULL OR h.external_name ILIKE $4 OR h.observed->>'fqdn' ILIKE $4) AND ($5::text IS NULL OR h.proposal->>'by' = $5)
          AND ($6::text IS NULL OR ${SERVER_REASON} = $6) AND ($7::uuid[] IS NULL OR h.id = ANY($7::uuid[]))
          AND ($8::text IS NULL OR h.proposal->>'action' = $8) AND ($9::text IS NULL OR ${SERVER_REASON} IS DISTINCT FROM $9) AND ($10::text IS NULL OR lower(h.observed->>'place') = lower($10))
        ORDER BY lower(h.external_name) ${sort === 'name' && direction === 'desc' ? 'DESC' : 'ASC'}, h.id`,
      [opts.tenantId, source, state, q ? `%${escapeLikePattern(q)}%` : null, oneOf(query.decided_by, INVENTORY_DECIDERS, 'decided_by'), oneOf(query.reason, SERVER_REASONS, 'reason'), updates && Array.from(updates.keys()), oneOf(query.action, ['create', 'link'], 'action'), oneOf(query.not_reason, SERVER_REASONS, 'not_reason'), query.place ? String(query.place) : null],
    );
    if (suggestedWanted(query)) {
      const records = await this.recordFacts(rows.filter((row) => row.proposal.suggested), opts);
      rows.splice(0, rows.length, ...rows.filter((row) => suggestedRecord(row, records.get(row.id) ?? [])));
    }
    if (sort === 'software') {
      const installed = await this.installedOn(rows, opts);
      rows.sort((a, b) => (installed(a.id).software - installed(b.id).software) * (direction === 'desc' ? -1 : 1));
    }
    return { items: await this.showServers(rows.slice((page - 1) * limit, page * limit), opts, updates ?? (state === 'ready' && rows.length > 0 ? await this.applying.updates(opts, { source, ready: true }) : null)), total: rows.length, page, limit };
  }

  async serverDetail(id: string, query: Record<string, unknown>, opts: InventoryOpts, rights: ApplicationRights) {
    const { manager: mg, tenantId } = opts;
    const [row] = UUID_RE.test(id) ? await this.servers(opts, [id]) : [];
    if (!row) throw new NotFoundException('Server not found');
    const { page, limit } = pageOf(query);
    // What waits for this server first, then what was left aside.
    const found = await withoutNestedLoops<Array<{ software_id: string; versions: string[] | null; total: number }>>(mg,
      `SELECT s.id AS software_id, array_agg(i.version ORDER BY i.version) FILTER (WHERE i.version <> '') AS versions, count(*) OVER ()::int AS total
         FROM inventory_installations i JOIN inventory_software s ON s.tenant_id = i.tenant_id AND s.id = i.software_id
        WHERE i.tenant_id = $1 AND i.host_id = $2 AND i.missing_since IS NULL
        GROUP BY s.id ORDER BY s.state = 'set_aside', lower(s.name), s.id LIMIT $3 OFFSET $4`, [tenantId, id, limit, (page - 1) * limit],
    );
    const read = found.length === 0 ? [] : await this.software(opts, { ids: found.map((item) => item.software_id) });
    const software = new Map((await this.showSoftware(read, opts, rights)).map((item) => [item.id, item]));
    return {
      ...(await this.showServers([row], opts))[0],
      installed: {
        items: found.flatMap(({ software_id, versions }) => {
          const item = software.get(software_id);
          return item ? [{ id: item.id, name: item.name, publisher: item.publisher, versions: versions ?? [], state: item.state, target: item.target }] : [];
        }),
        total: found[0]?.total ?? 0, page, limit,
      },
      history: await this.history('inventory_servers', id, opts, rights),
    };
  }

  /** With `suggested`: the questions Kad has an answer to confirm for, as this person sees them. */
  private async suggestedOnly(rows: SoftwareRow[], query: Record<string, unknown>, { manager: mg, tenantId }: InventoryOpts, rights: ApplicationRights): Promise<SoftwareRow[]> {
    if (!suggestedWanted(query)) return rows;
    const held = rows.filter((row) => row.suggested);
    const show = await this.presenter(held.flatMap((row) => row.candidates), mg, tenantId, rights);
    return held.filter((row) => suggestedChoice(row, show));
  }

  // ==================== DECISIONS ====================

  /** The product each of these lines is, for the application a person or Kad says it is: what it was read as, when the name is the same, else its own name. */
  private async ownProducts(rows: readonly SoftwareRow[], show: Awaited<ReturnType<InventoryListsService['presenter']>>, { manager: mg, tenantId }: InventoryOpts): Promise<(row: SoftwareRow) => SoftwareProduct> {
    const ids = rows.flatMap(({ candidates }) => candidates.flatMap((target) => (target.kind === 'technology' ? [target.id] : [])));
    const records: Array<{ id: string; name: string; editor: string | null; catalog_key: string | null; cve_names: unknown }> = ids.length === 0 ? [] : await mg.query(
      `SELECT id, name, editor, catalog_key, cve_names FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)} AND id = ANY($2::uuid[])`, [tenantId, ids],
    );
    const ofRecord = (id: string): SoftwareProduct | null => {
      const row = records.find((record) => record.id === id);
      const [published] = publishedNames(row?.cve_names);
      if (!row) return null;
      if (row.catalog_key) return { kind: 'catalog', key: row.catalog_key, name: row.name, editor: row.editor };
      return published?.vendor ? { kind: 'cve_name', vendor: published.vendor, product: published.product, name: row.name, editor: row.editor } : { kind: 'new', name: row.name, editor: row.editor };
    };
    return (row) => {
      for (const target of row.candidates) {
        const product = target.kind === 'technology' ? ofRecord(target.id) : productOf(target);
        const { same_publisher, exact_name } = factsOf(row, show.names(target.kind === 'application' && product ? product : target));
        if (product && (row.reason === 'application_name' || (exact_name && same_publisher !== false))) return product;
      }
      return { kind: 'new', name: row.name, editor: shownPublisher(row.publisher, row.package_format) };
    };
  }

  /** One product is one record: the lines nobody decided on follow the one that says its type, or the application it is (`alignProducts`). What is written for an application stays. */
  private async followDecisions(opts: InventoryOpts): Promise<void> {
    const { manager: mg, tenantId, userId = null } = opts;
    type Follower = Parameters<typeof auditedSoftware>[0] & { id: string; reason: string; candidates: SoftwareTarget[]; decided_at: null };
    const rows: Follower[] = await mg.query(
      `SELECT s.id, s.name, s.publisher, s.state, s.reason, s.target, s.candidates, s.decided_as, s.decided_at, s.decision_note FROM inventory_software s
        WHERE s.tenant_id = $1 AND s.state = 'ready' AND s.decided_at IS NULL AND s.technology_id IS NULL AND (s.target_kind <> 'application' OR s.application_id IS NOT NULL AND s.target->'product' IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM inventory_installations i WHERE i.tenant_id = $1 AND i.software_id = s.id AND (i.link_id IS NOT NULL OR i.assignment_id IS NOT NULL OR i.applied_to IS NOT NULL)))
        ORDER BY s.id`, [tenantId],
    );
    const followed = alignProducts([...await decidedProducts(mg, tenantId), ...rows.map((row) => ({ ...row, own: row.candidates[0] ?? null }))]);
    const changes = followed.flatMap(({ row, target }) => ('reason' in row && JSON.stringify(sorted(row.target)) !== JSON.stringify(sorted(target)) ? [{ row, target }] : []));
    if (changes.length === 0) return;
    await writeSoftware(mg, tenantId, changes.map(({ row, target }) => ({ id: row.id, state: 'ready', reason: row.reason, ...targetColumns(target) })));
    await writeAuditLogs(mg, changes.map(({ row, target }) => ({
      table: 'inventory_software', recordId: row.id, action: 'update' as const, before: auditedSoftware(row), after: auditedSoftware({ ...row, target }), userId, ...opts.audit,
    })));
  }

  /** Accept takes what the row proposes: Kad's suggestion, else the first candidate. `choices`: what the person saw (`choice` by id); a row that proposes something else since is left. */
  async decideSoftware(body: { ids?: unknown; decision?: unknown; note?: unknown; choices?: unknown }, opts: InventoryOpts, rights: ApplicationRights) {
    const ids = idsOf(body?.ids);
    const decision = (body?.decision ?? {}) as SoftwareDecision;
    if (!['link', 'accept', 'set_aside'].includes(decision.action)) throw new BadRequestException("decision.action must be 'link', 'accept' or 'set_aside'.");
    const { manager: mg, tenantId, userId = null } = opts;
    const target = decision.action === 'link' ? await this.targetOf(decision.target, opts, rights) : null;
    await lockInventory(mg, tenantId);
    const rows = await this.software(opts, { ids });
    const skipped = ids.filter((id) => !rows.some((row) => row.id === id)).map((id) => ({ id, reason: 'not_found' }));
    const presented = await this.presenter(rows.flatMap((row) => row.candidates), mg, tenantId, rights);
    const show = decision.action === 'accept' ? presented : null;
    const productOfRow = await this.ownProducts(rows, presented, opts);
    const note = noteOf(body.note);
    const changes: Array<Parameters<typeof writeSoftware>[2][number]> = [];
    let left_links = 0;
    for (const row of rows) {
      const suggested = show ? suggestedChoice(row, show) : null;
      const taken = suggested === NEW_UTILITY ? newUtility(row) : show ? suggestedFirst(row.candidates, suggested, targetKey).find((candidate) => show(candidate)) ?? null : target;
      // An application says what it follows: the product of its line, when the person names none.
      const next = taken && isApplication(taken) && !taken.product ? { ...taken, product: productOfRow(row) } : taken;
      const proposed = suggested === SET_ASIDE || suggested === NEW_UTILITY ? suggested : next && targetKey(next);
      if (suggested === SET_ASIDE && !changedSince(body.choices, row.id, SET_ASIDE)) changes.push({ id: row.id, state: 'set_aside', reason: 'person', note, ...targetColumns(null) });
      else if (show && !next) skipped.push({ id: row.id, reason: suggested ? 'changed' : 'no_candidate' });
      else if (show && next!.kind === 'application' && (!rights.write || 'withheld' in show(next!)!)) skipped.push({ id: row.id, reason: 'withheld' });
      else if (show && changedSince(body.choices, row.id, proposed!)) skipped.push({ id: row.id, reason: 'changed' });
      else changes.push({ id: row.id, state: next ? 'ready' : 'set_aside', reason: 'person', note, ...targetColumns(next) });
    }
    if (changes.length > 0) {
      await writeSoftware(mg, tenantId, changes, { as: 'person', userId });
      left_links = await this.detachSoftware(mg, tenantId, changes.map(({ id }) => id), opts);
      await this.followDecisions(opts);
    }
    return { ...await this.softwareChanged(rows, changes.map(({ id }) => id), skipped, opts, rights), left_links };
  }

  async undoSoftware(body: { ids?: unknown }, opts: InventoryOpts, rights: ApplicationRights) {
    const ids = idsOf(body?.ids);
    const { manager: mg, tenantId } = opts;
    await lockInventory(mg, tenantId);
    const rows = await this.software(opts, { ids });
    const decided = rows.filter((row) => row.decided_at).map(({ id }) => id);
    const skipped = ids.filter((id) => !decided.includes(id)).map((id) => ({ id, reason: rows.some((row) => row.id === id) ? 'not_decided' : 'not_found' }));
    let left_links = 0;
    if (decided.length > 0) {
      await writeSoftware(mg, tenantId, decided.map((id) => ({ id, state: 'to_decide', reason: 'unknown', ...targetColumns(null) })), null);
      await this.reading.recognizeAgain(mg, tenantId, decided);
      left_links = await this.detachSoftware(mg, tenantId, decided, opts);
      await this.followDecisions(opts);
      // Found again by the rules, the software keeps its links: the number a person had let it fill is asked again.
      const held = await withoutNestedLoops<Array<{ link_id: string }>>(mg,
        `SELECT DISTINCT i.link_id FROM inventory_installations i WHERE i.tenant_id = $1 AND i.software_id = ANY($2::uuid[]) AND i.link_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM inventory_installations o WHERE o.tenant_id = $1 AND o.link_id = i.link_id AND o.missing_since IS NULL AND NOT o.software_id = ANY($2::uuid[]))`, [tenantId, decided],
      );
      await this.applying.giveNumbersBack(held.map(({ link_id }) => link_id), opts);
    }
    return { ...await this.softwareChanged(rows, decided, skipped, opts, rights), left_links };
  }

  /** `createsSites`: the person may create a site, here with the servers it is for. */
  async decideServers(body: { ids?: unknown; decision?: unknown; note?: unknown; choices?: unknown }, opts: InventoryOpts, createsSites = false) {
    const ids = idsOf(body?.ids);
    const decision = (body?.decision ?? {}) as ServerDecision;
    if (!['link', 'create', 'accept', 'set_aside'].includes(decision.action)) throw new BadRequestException("decision.action must be 'link', 'create', 'accept' or 'set_aside'.");
    if (decision.action === 'link' && ids.length !== 1) throw new BadRequestException('A record is chosen for one server at a time.');
    const { manager: mg, tenantId } = opts;
    const asset = decision.action === 'create' && decision.asset != null ? await this.newAssetOf(decision.asset, opts, createsSites) : null;
    const answer = decision.action === 'create' && decision.site != null ? await this.siteAnswerOf(decision.site, opts, createsSites) : undefined;
    const proposed = decision.action === 'create' && !asset ? await newServerDefaults(mg, tenantId, (await this.itOps.getSettings(tenantId, { manager: mg })).serverKinds) : null;
    if (decision.action === 'link' && !UUID_RE.test(String(decision.asset_id))) throw new BadRequestException('asset_id is required.');
    await lockInventory(mg, tenantId);
    const rows = await this.servers(opts, ids);
    const skipped = ids.filter((id) => !rows.some((row) => row.id === id)).map((id) => ({ id, reason: 'not_found' }));
    const at = new Date().toISOString();
    const note = noteOf(body.note);
    const taken = new Set<string>();
    const named = decision.action === 'create' ? await this.takenNames(rows, opts) : new Set<string>();
    const changes: Array<{ row: ServerRow; proposal: Proposal }> = [];
    // What Accept takes: Kad's suggestion, else the first record.
    const records = decision.action === 'accept' ? await this.recordFacts(rows, opts) : null;
    const suggestions = new Map(rows.map((row) => [row.id, records && suggestedRecord(row, records.get(row.id)!)]));
    for (const row of rows) {
      const by = { by: 'person' as const, reason: 'person', at, ...(opts.userId ? { person: opts.userId } : {}), ...(note ? { note } : {}) };
      if (decision.action === 'set_aside') changes.push({ row, proposal: { ...by, action: 'set_aside' } });
      else if (decision.action === 'create') {
        // Refused now, when the person can still answer something else.
        const names = [`|${assetNameKey(row.name)}`, `${row.source}|${assetNameKey(row.name)}`];
        const { asset: created, missing }: NewServerProposal = asset ? { asset } : proposed!(row.source, row.observed, { answer });
        const refusal = row.asset_id && (row.state === 'applied' || row.state === 'missing') ? 'already_linked' : names.some((name) => named.has(name)) ? 'asset_name_taken' : missing === 'no_location' ? missing : null;
        if (refusal && ids.length === 1) {
          const message = { already_linked: 'This server already has its record.', asset_name_taken: `An asset already has the name ${row.name}.`, no_location: 'A server needs a location, and this workspace has none yet.' }[refusal];
          throw new ConflictException({ statusCode: 409, code: refusal, message });
        }
        if (refusal) { skipped.push({ id: row.id, reason: refusal }); continue; }
        named.add(names[1]);
        // A new server for this person, whose place still has no site: that question comes first.
        changes.push({ row, proposal: created ? { ...by, action: 'create', asset: created } : { ...by, reason: 'site_unknown' } });
      } else {
        const assetId = decision.action === 'link' ? decision.asset_id : suggestions.get(row.id)?.id ?? row.candidate_asset_ids[0];
        // Two machines he suggests one record for: neither, unless the person takes one alone.
        const twice = !!suggestions.get(row.id) && rows.some((other) => other.id !== row.id && other.source === row.source && suggestions.get(other.id)?.id === assetId);
        const refusal = !assetId ? 'no_candidate' : twice || taken.has(`${row.source}|${assetId}`) ? 'record_taken' : await this.recordRefusal(assetId, row, opts)
          ?? (decision.action === 'accept' && changedSince(body.choices, row.id, `asset:${assetId}`) ? 'changed' : null);
        if (refusal && decision.action === 'link') {
          if (refusal === 'asset_not_found') throw new NotFoundException('Asset not found');
          throw new ConflictException({ statusCode: 409, code: refusal, message: refusal === 'record_taken' ? 'Another server of this inventory already has this record.' : 'A cluster is several servers: choose one of them.' });
        }
        if (refusal) { skipped.push({ id: row.id, reason: refusal }); continue; }
        taken.add(`${row.source}|${assetId}`);
        changes.push({ row, proposal: { ...by, action: 'link', asset_id: assetId } });
      }
    }
    return this.serversChanged(changes, skipped, opts, await this.displaced(changes, opts));
  }

  /** The names no new record can take: those of the assets, and, for a machine of the same source, those of the records it already asks for (`<source>|<name>`). */
  private async takenNames(rows: readonly ServerRow[], { manager: mg, tenantId }: InventoryOpts): Promise<Set<string>> {
    const held: Array<{ key: string }> = await mg.query(
      `SELECT '|' || lower(btrim(name)) AS key FROM assets WHERE tenant_id = $1 AND lower(btrim(name)) = ANY($2::text[])
       UNION ALL
       SELECT source || '|' || lower(btrim(external_name)) FROM asset_external_links
        WHERE tenant_id = $1 AND observed IS NOT NULL AND state = 'ambiguous' AND (proposal->>'action' = 'create' OR proposal->>'reason' = 'site_unknown') AND lower(btrim(external_name)) = ANY($2::text[]) AND NOT id = ANY($3::uuid[])`,
      [tenantId, rows.map((row) => assetNameKey(row.name)), rows.map(({ id }) => id)],
    );
    return new Set(held.map(({ key }) => key));
  }

  /** The machines the rules or Kad gave a record that a person now gives another one: questions again. */
  private async displaced(changes: readonly ServerChange[], opts: InventoryOpts) {
    const taken = changes.filter(({ proposal }) => proposal.asset_id);
    if (taken.length === 0) return [];
    const found: Array<{ id: string }> = await opts.manager.query(
      `SELECT id FROM asset_external_links WHERE tenant_id = $1 AND observed IS NOT NULL AND state = 'ambiguous' AND proposal->>'by' <> 'person'
          AND (source, proposal->>'asset_id') IN (SELECT * FROM unnest($2::text[], $3::text[])) AND NOT id = ANY($4::uuid[])`,
      [opts.tenantId, taken.map(({ row }) => row.source), taken.map(({ proposal }) => proposal.asset_id), taken.map(({ row }) => row.id)],
    );
    return (await this.servers(opts, found.map(({ id }) => id))).map((row) => ({
      row, proposal: { by: 'rule' as const, reason: 'record_taken', ...(row.proposal.for_person ? { for_person: true as const } : {}) }, candidates: [row.proposal.asset_id!],
    }));
  }

  // ==================== PLACES ====================

  /**
   * Where a source says its servers are, and the site each place is: those with a server that counts, those several of
   * them stand in, and those a person answered. `servers`: in the place or below it. `asked`: the new servers that wait for its site.
   * `beside`: the other places that wait in the same one, which one answer may settle with this one.
   */
  async places(sourceRaw: unknown, { manager: mg, tenantId }: InventoryOpts) {
    const source = oneOf(sourceRaw, INVENTORY_SOURCES, 'source');
    if (!source) throw new BadRequestException(`source must be one of: ${INVENTORY_SOURCES.join(', ')}.`);
    const rows: Array<{ place: string; name: string; asked: boolean }> = await mg.query(
      `SELECT h.observed->>'place' AS place, h.external_name AS name, ${SERVER_STATE} = 'to_decide' AND ${SERVER_REASON} = 'site_unknown' AS asked
         FROM ${SERVERS} AND h.observed ? 'place' AND ${SERVER_STATE} NOT IN ('set_aside', 'missing') ORDER BY lower(h.external_name), h.id`, [tenantId, source],
    );
    const sites = await sitesOf(mg, tenantId, source);
    const known = new Map<string, { place: string; asked: string[] }>();
    for (const place of [...rows.map((row) => row.place), ...Object.keys(sites.answers)]) if (!known.has(placeKey(place))) known.set(placeKey(place), { place, asked: [] });
    for (const row of rows) if (row.asked) known.get(placeKey(row.place))!.asked.push(row.name);
    const waiting = Array.from(known.values()).filter(({ asked }) => asked.length > 0);
    // The place several others stand in: one answer there is enough for all of them.
    const below = new Map<string, { place: string; branches: Set<string> }>();
    for (const { place } of known.values()) {
      const path = placeAndAbove(place);
      path.slice(1).forEach((above, index) => {
        const held = below.get(placeKey(above)) ?? { place: above, branches: new Set<string>() };
        below.set(placeKey(above), { ...held, branches: held.branches.add(placeKey(path[index])) });
      });
    }
    for (const [key, { place, branches }] of below) if (branches.size > 1 && !known.has(key)) known.set(key, { place, asked: [] });
    const shown = (found: SiteFound | null) => {
      if (!found) return null;
      const site: Site | { new_location: NewSite } = 'location_id' in found.answer ? sites.byId.get(found.answer.location_id)! : found.answer;
      return { ...site, name: found.name, from: found.from, at: found.at };
    };
    return {
      items: Array.from(known.values(), ({ place, asked }) => {
        const [, above] = placeAndAbove(place);
        const beside = above && asked.length > 0 ? waiting.filter((other) => other.place !== place && isWithin(other.place, above)).length : 0;
        return {
          place, servers: rows.filter((row) => placeKey(row.place) === placeKey(place) || isWithin(row.place, place)).length, asked: asked.length, asked_names: asked.slice(0, SERVERS_NAMED),
          site: shown(sites.of(place)), beside: beside > 0 ? { place: above, places: beside } : null,
        };
      }).sort((a, b) => a.place.localeCompare(b.place, 'en', { sensitivity: 'base', numeric: true })),
    };
  }

  /** The site a place of GLPI is, or null to forget the answer: the new servers follow at once, the records that say another one are differences. */
  async answerPlace(body: { place?: unknown; site?: unknown }, opts: InventoryOpts, createsSites: boolean) {
    const { manager: mg, tenantId } = opts;
    await lockInventory(mg, tenantId);
    const { items } = await this.places('glpi', opts);
    const wanted = typeof body?.place === 'string' ? placeKey(body.place) : '';
    const place = items.flatMap((item) => placeAndAbove(item.place)).find((one) => placeKey(one) === wanted);
    if (!place) throw new BadRequestException('place is not a place of the inventory of GLPI.');
    await this.glpiConfig.savePlace(mg, tenantId, place, body.site == null ? null : await this.siteAnswerOf(body.site, opts, createsSites), opts.userId ?? null);
    await this.reading.settlePlaces('glpi', opts);
    return this.places('glpi', opts);
  }

  async undoServers(body: { ids?: unknown }, opts: InventoryOpts) {
    const ids = idsOf(body?.ids);
    const { manager: mg, tenantId } = opts;
    await lockInventory(mg, tenantId);
    const rows = await this.servers(opts, ids);
    const decided = rows.filter((row) => row.proposal.by !== 'rule' || row.state === 'applied' || row.state === 'missing');
    const skipped = ids.filter((id) => !decided.some((row) => row.id === id)).map((id) => ({ id, reason: rows.some((row) => row.id === id) ? 'not_decided' : 'not_found' }));
    // The rules find the record it has: there is nothing to take back.
    const changes = (await this.reading.proposeAgain(mg, tenantId, decided)).map((change) => ({ ...change, proposal: { ...change.proposal, for_person: true as const } })).filter(({ row, proposal }) => {
      const same = row.state === 'applied' && proposal.asset_id === row.asset_id;
      if (same) skipped.push({ id: row.id, reason: 'unchanged' });
      return !same;
    });
    return this.serversChanged(changes, skipped, opts);
  }

  // ==================== REPORTS ====================

  async reports(query: Record<string, unknown>, { manager: mg, tenantId }: InventoryOpts) {
    const kind = oneOf(query.kind, ['read', 'apply'], 'kind');
    const { page, limit } = pageOf(query);
    const rows: Array<{ id: string; kind: string; at: Date; by: string | null; report: Record<string, any>; total: number }> = await mg.query(
      `SELECT l.id, l.action AS kind, l.created_at AS at, ${PERSON} AS by, l.after_json AS report, count(*) OVER ()::int AS total
         FROM audit_log l LEFT JOIN users u ON u.tenant_id = l.tenant_id AND u.id = l.user_id
        WHERE l.tenant_id = $1 AND l.table_name = '${INVENTORY_REPORT_TABLE}' AND ($2::text IS NULL OR l.action = $2)
        ORDER BY l.created_at DESC, l.id LIMIT $3 OFFSET $4`,
      [tenantId, kind, limit, (page - 1) * limit],
    );
    return { items: rows.map(({ report, total: _, ...row }) => ({ ...row, source: report.source ?? null, filename: report.filename ?? null, counts: row.kind === 'read' ? report.counts : countsOf(report) })), total: rows[0]?.total ?? 0, page, limit };
  }

  async report(id: string, { manager: mg, tenantId }: InventoryOpts, rights: ApplicationRights) {
    const [row]: Array<{ id: string; kind: string; at: Date; by: string | null; report: Record<string, any> }> = UUID_RE.test(id) ? await mg.query(
      `SELECT l.id, l.action AS kind, l.created_at AS at, ${PERSON} AS by, l.after_json AS report
         FROM audit_log l LEFT JOIN users u ON u.tenant_id = l.tenant_id AND u.id = l.user_id
        WHERE l.tenant_id = $1 AND l.table_name = '${INVENTORY_REPORT_TABLE}' AND (l.id = $2 OR l.record_id = $2)`,
      [tenantId, id],
    ) : [];
    if (!row) throw new NotFoundException('Report not found');
    const { report, ...head } = row;
    return { ...head, ...(row.kind === 'apply' ? await nameApplications(report as Named, rights) : report) };
  }

  // ==================== KAD ====================

  /**
   * The questions Kad may answer after a reading, for the person whose reading it is, each with its closed
   * list: the `choice` of its candidates, `set_aside` for a software, and `ask_person`. The others are a
   * person's (`for_person`), and one he left to them is not asked again until its facts change.
   */
  async questions(query: Record<string, unknown>, opts: InventoryOpts, rights: ApplicationRights) {
    const { page, limit } = pageOf(query);
    const slice = <T>(rows: readonly T[]) => rows.slice((page - 1) * limit, page * limit);
    const asked = await this.askedOfKad(await this.software(opts, { state: 'to_decide' }), opts, rights);
    asked.sort(({ row: a }, { row: b }) => b.servers - a.servers || (a.id < b.id ? -1 : 1));
    const software = slice(asked);
    const shown = await this.showSoftware(software.map(({ row }) => row), opts, rights);
    const machines = await this.machinesOfKad(await this.openServers(opts), opts);
    const servers = slice(machines);
    const shownServers = await this.showServers(servers.map(({ row }) => row), opts);
    return {
      software: { items: shown.map((item, index) => ({ ...item, choices: software[index].choices })), total: asked.length, page, limit },
      servers: { items: shownServers.map((item, index) => ({ ...item, choices: servers[index].choices })), total: machines.length, page, limit },
    };
  }

  /** How many questions wait for Kad: those he has not looked at yet. */
  async remainingForKad(opts: InventoryOpts, rights: ApplicationRights): Promise<number> {
    const software = await this.askedOfKad(await this.software(opts, { state: 'to_decide' }), opts, rights);
    return software.length + (await this.machinesOfKad(await this.openServers(opts), opts)).length;
  }

  private openServers({ manager: mg, tenantId }: InventoryOpts): Promise<ServerRow[]> {
    return mg.query(`${this.serversSql()} AND ${SERVER_STATE} = 'to_decide' ORDER BY h.id`, [tenantId, null]);
  }

  /**
   * Kad's answers. Each one is checked here, whatever he was shown: a question still open and his to
   * answer, a choice of its list. The others are left to the person, with the reason. A doubt
   * (`ask_person`) decides nothing: the question stays, with what he says is missing, or what he suggests
   * (`suggested`, of the same list) for the person to confirm. Nothing is
   * written on a record before a person applies.
   */
  async answerAsKad(answers: { software?: readonly KadAnswer[]; servers?: readonly KadAnswer[] }, opts: InventoryOpts, rights: ApplicationRights) {
    const { manager: mg, tenantId, userId = null } = opts;
    const [software, servers] = [answersOf(answers.software), answersOf(answers.servers)];
    await lockInventory(mg, tenantId);

    const rows = software.size > 0 ? await this.software(opts, { ids: Array.from(software.keys()) }) : [];
    const open = new Map((await this.askedOfKad(rows, opts, rights)).map((item) => [item.row.id, item]));
    const productOfRow = await this.ownProducts(rows, await this.presenter(rows.flatMap((row) => row.candidates), mg, tenantId, rights), opts);
    const skipped: Array<{ id: string; reason: string }> = [];
    const changes: Array<Parameters<typeof writeSoftware>[2][number]> = [];
    const doubts: { software: Doubt[]; servers: Doubt[] } = { software: [], servers: [] };
    const fits = (choices: readonly string[], { choice, suggested }: KadAnswer) => choices.includes(choice) && (!suggested || (choice === ASK_PERSON && suggested.choice !== ASK_PERSON && choices.includes(suggested.choice)));
    for (const [id, answer] of software) {
      const { choice, why, suggested = null } = answer;
      const row = rows.find((item) => item.id === id);
      const question = open.get(id);
      if (!row) skipped.push({ id, reason: 'not_found' });
      else if (!question) skipped.push({ id, reason: row.state === 'to_decide' && !row.for_person && !row.decision_note ? 'withheld' : 'not_asked' });
      // A utility nobody has a record of is a person's to confirm.
      else if (!fits(question.choices, answer) || choice === NEW_UTILITY) skipped.push({ id, reason: 'not_a_choice' });
      else if (choice === ASK_PERSON) doubts.software.push({ id, note: why, suggested });
      else {
        const chosen = row.candidates.find((target) => targetKey(target) === choice) ?? null;
        changes.push({ id, state: choice === SET_ASIDE ? 'set_aside' : 'ready', reason: 'kad', note: why, ...targetColumns(chosen && typedAs(chosen, answer.type, row, productOfRow(row), rights)) });
      }
    }
    if (changes.length > 0) {
      await writeSoftware(mg, tenantId, changes, { as: 'kad', userId: null });
      await this.detachSoftware(mg, tenantId, changes.map(({ id }) => id));
      await this.followDecisions(opts);
    }

    const hosts = servers.size > 0 ? await this.servers(opts, Array.from(servers.keys())) : [];
    const machines = new Map((await this.machinesOfKad(hosts, opts)).map((item) => [item.row.id, item]));
    const at = new Date().toISOString();
    const left: Array<{ id: string; reason: string }> = [];
    const moves: ServerChange[] = [];
    for (const [id, given] of servers) {
      const { choice, why, suggested = null } = given;
      const question = machines.get(id);
      const twice = choice !== ASK_PERSON && Array.from(servers).some(([other, answer]) => other !== id && answer.choice === choice);
      if (!hosts.some((row) => row.id === id)) left.push({ id, reason: 'not_found' });
      else if (!question) left.push({ id, reason: 'not_asked' });
      else if (!fits(question.choices, given)) left.push({ id, reason: 'not_a_choice' });
      else if (choice === ASK_PERSON) doubts.servers.push({ id, note: why, suggested });
      else if (twice) left.push({ id, reason: 'record_taken' });
      else moves.push({ row: question.row, proposal: { by: 'kad', reason: 'kad', at, note: why, action: 'link', asset_id: choice.slice('asset:'.length) } });
    }
    await this.leaveToPerson(doubts, opts);
    return {
      software: { ...await this.softwareChanged(rows, changes.map(({ id }) => id), skipped, opts, rights), left: doubts.software.length, suggested: doubts.software.filter(({ suggested }) => suggested).length },
      servers: { ...await this.serversChanged(moves, left, { ...opts, userId }), left: doubts.servers.length, suggested: doubts.servers.filter(({ suggested }) => suggested).length },
    };
  }

  /** What Kad could not settle, and what is missing or suggested: a note on the question, which nobody has decided. */
  private async leaveToPerson(doubts: { software: readonly Doubt[]; servers: readonly Doubt[] }, { manager: mg, tenantId }: InventoryOpts): Promise<void> {
    if (doubts.software.length > 0) {
      await mg.query(
        `UPDATE inventory_software s SET decision_note = d.note, target = NULLIF(d.suggested, 'null'::jsonb) FROM jsonb_to_recordset($2::jsonb) AS d(id uuid, note text, suggested jsonb)
          WHERE s.tenant_id = $1 AND s.id = d.id AND s.decided_at IS NULL AND s.target_kind IS NULL`,
        [tenantId, JSON.stringify(doubts.software)],
      );
    }
    if (doubts.servers.length > 0) {
      await mg.query(
        `UPDATE asset_external_links h SET proposal = h.proposal || jsonb_strip_nulls(jsonb_build_object('note', d.note, 'suggested', d.suggested)), updated_at = now() FROM jsonb_to_recordset($2::jsonb) AS d(id uuid, note text, suggested jsonb) WHERE h.tenant_id = $1 AND h.id = d.id`,
        [tenantId, JSON.stringify(doubts.servers)],
      );
    }
  }

  /** The software Kad may answer for, and with what; one he left to a person has his note. One an application the person may not write could be stays with a person who may. */
  private async askedOfKad(rows: readonly SoftwareRow[], { manager: mg, tenantId }: InventoryOpts, rights: ApplicationRights): Promise<Array<{ row: SoftwareRow; choices: string[] }>> {
    const asked = rows.filter((row) => row.state === 'to_decide' && !row.for_person && !row.decision_note);
    const show = await this.presenter(asked.flatMap((row) => row.candidates), mg, tenantId, rights);
    return asked.flatMap((row) => {
      const candidates = row.candidates.filter((target) => show(target));
      if (candidates.some((target) => target.kind === 'application' && (!rights.write || 'withheld' in show(target)!))) return [];
      // An application has this name: only a person makes a second record beside it.
      const named = candidates.some(({ kind }) => kind === 'application');
      return [{ row, choices: [...candidates.filter((target) => !named || !createdKind(target)).map(targetKey), ...(row.candidates.length === 0 ? [NEW_UTILITY] : []), SET_ASIDE, ASK_PERSON] }];
    });
  }

  /**
   * The machines Kad may answer for: those with a record nothing contradicts. He never creates one, never
   * gives one that another machine has or that says another one, and sets no machine aside: only a person
   * knows that a server does not count.
   */
  private async machinesOfKad(rows: readonly ServerRow[], opts: InventoryOpts): Promise<Array<{ row: ServerRow; choices: string[] }>> {
    const asked = rows.filter((row) => row.state === 'to_decide' && !serverForPerson(row) && !row.proposal.note);
    const records = await this.recordFacts(asked, opts);
    return asked.flatMap((row) => {
      const free = records.get(row.id)!.filter(isFree);
      return free.length > 0 ? [{ row, choices: [...free.map(({ choice }) => choice), ASK_PERSON] }] : [];
    });
  }

  // ==================== INSIDE ====================

  private async software(opts: InventoryOpts, filter: { state?: string; reason?: string | null; source?: string | null; q?: string | null; ids?: readonly string[]; decidedBy?: InventoryDecider | null; waiting?: boolean; type?: SoftwareType | null }): Promise<SoftwareRow[]> {
    const { manager: mg, tenantId } = opts;
    const fills = await this.applying.numbersToFill(opts, filter.source as InventorySource | null | undefined);
    const rows = await withoutNestedLoops<SoftwareRow[]>(mg,
      `WITH seen AS (${seenSql('$8')})
       SELECT s.id, s.publisher, s.name, s.package_format, ${SOFTWARE_STATE} AS state, ${SOFTWARE_REASON} AS reason, s.candidates,
              CASE WHEN s.target_kind IS NULL OR ${LOST} THEN NULL ELSE s.target END AS target, ${SOFTWARE_TYPE} AS type, CASE WHEN s.target_kind IS NULL AND s.state = 'to_decide' THEN s.target END AS suggested, s.decided_at, s.decided_as, ${PERSON} AS decided_by_name, s.decision_note,
              (s.for_person OR s.decided_as IS NOT DISTINCT FROM 'person' OR ${LOST} IS TRUE OR s.reason IN ('target_deleted', 'refused')) AS for_person,
              COALESCE(seen.servers, 0) AS servers, COALESCE(seen.pending, 0) AS pending, COALESCE(seen.written, 0) AS written, COALESCE(seen.servers_to_decide, 0) AS servers_to_decide
         FROM inventory_software s ${filter.ids ? 'LEFT JOIN' : 'JOIN'} seen ON seen.software_id = s.id
         ${RECORD_OF}
         LEFT JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.decided_by
        WHERE s.tenant_id = $1 AND ($3::text IS NULL OR ${SOFTWARE_STATE} = $3) AND ($4::text IS NULL OR s.name ILIKE $4 OR s.publisher ILIKE $4)
          AND ($5::uuid[] IS NULL OR s.id = ANY($5::uuid[])) AND ($6::text IS NULL OR COALESCE(s.decided_as, 'rule') = $6)
          AND ($7::text IS NULL OR ${SOFTWARE_REASON} = $7) AND ($9::text IS NULL OR ${SOFTWARE_TYPE} = $9)${filter.waiting ? ` AND ${WAITING}` : ''}`,
      [tenantId, filter.source ?? null, filter.state ?? null, filter.q ? `%${escapeLikePattern(filter.q)}%` : null, filter.ids ?? null, filter.decidedBy ?? null, filter.reason ?? null, idsToFill(fills), filter.type ?? null],
    );
    return rows.map((row) => ({ ...row, fills: fills.get(row.id) ?? [] }));
  }

  private serversSql(): string {
    return `SELECT h.id, h.source, h.external_id, h.external_name AS name, h.observed, h.proposal, h.candidate_asset_ids, ${SERVER_STATE} AS state, ${SERVER_REASON} AS reason,
                   a.id AS asset_id, a.asset_reference, a.name AS asset_name
              FROM ${SERVERS}`;
  }

  /** How much software each machine has, and how much of it is not written, the set aside one left out. */
  private async installedOn(rows: readonly ServerRow[], opts: InventoryOpts): Promise<(id: string) => { software: number; pending: number }> {
    const { manager: mg, tenantId } = opts;
    const fills = rows.length === 0 ? new Map<string, NumbersToFill>() : await this.applying.numbersToFill(opts);
    const counts = rows.length === 0 ? [] : await withoutNestedLoops<Array<{ host_id: string; software: number; pending: number }>>(mg,
      `SELECT i.host_id, count(*)::int AS software, count(*) FILTER (WHERE s.state <> 'set_aside' AND NOT ${LEFT_UTILITY} AND ${toWriteSql('i', '$3')})::int AS pending
         FROM inventory_installations i JOIN inventory_software s ON s.tenant_id = i.tenant_id AND s.id = i.software_id
        WHERE i.tenant_id = $1 AND i.host_id = ANY($2::uuid[]) AND i.missing_since IS NULL GROUP BY i.host_id`,
      [tenantId, rows.map(({ id }) => id), idsToFill(fills)],
    );
    const found = new Map(counts.map((row) => [row.host_id, row]));
    return (id) => found.get(id) ?? { software: 0, pending: 0 };
  }

  private servers({ manager: mg, tenantId }: InventoryOpts, ids: readonly string[]): Promise<ServerRow[]> {
    return mg.query(`${this.serversSql()} AND h.id = ANY($3::uuid[]) ORDER BY h.id`, [tenantId, null, ids]);
  }

  private async showSoftware(rows: readonly SoftwareRow[], opts: InventoryOpts, rights: ApplicationRights) {
    const { manager: mg, tenantId } = opts;
    const show = await this.presenter(rows.flatMap((row) => [...row.candidates, ...(row.target ? [row.target] : [])]), mg, tenantId, rights);
    const cves = await this.knownCves(opts, rows.flatMap((row) => [...row.candidates, ...(leadOf(row) ? [leadOf(row)!] : [])]));
    // Read once for all: the versions of each software on the machines that count, with their system, and every source it comes from.
    const versions = rows.length === 0 ? [] : await withoutNestedLoops<Array<{ software_id: string; sources: string[]; platforms: string[] | null; versions: Array<{ version: string | null; servers: number }> | null; total: number; server_names: string[] | null }>>(mg,
      `WITH found AS (
         SELECT i.software_id, i.version, h.source, h.observed->'os'->>'name' AS platform, h.state IN ('ambiguous', 'linked') AS counted, count(DISTINCT i.host_id)::int AS servers
           FROM inventory_installations i JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id
          WHERE i.tenant_id = $1 AND i.missing_since IS NULL AND i.software_id = ANY($2::uuid[]) GROUP BY 1, 2, 3, 4, 5),
       numbers AS (
         SELECT software_id, jsonb_build_object('version', NULLIF(version, ''), 'servers', sum(servers)) AS item, row_number() OVER (PARTITION BY software_id ORDER BY sum(servers) DESC, version DESC) AS rank
           FROM found WHERE counted GROUP BY software_id, version),
       versions AS (SELECT software_id, (array_agg(item ORDER BY rank))[1:${VERSIONS_SHOWN}] AS versions, count(*)::int AS total FROM numbers GROUP BY software_id),
       hosts AS (
         SELECT i.software_id, (array_agg(DISTINCT h.external_name ORDER BY h.external_name))[1:${SERVERS_NAMED}] AS names
           FROM inventory_installations i JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id AND h.state IN ('ambiguous', 'linked')
          WHERE i.tenant_id = $1 AND i.missing_since IS NULL AND i.software_id = ANY($2::uuid[]) GROUP BY i.software_id)
       SELECT f.software_id, array_agg(DISTINCT f.source ORDER BY f.source) AS sources, (array_agg(DISTINCT f.platform ORDER BY f.platform) FILTER (WHERE f.counted AND f.platform IS NOT NULL))[1:${PLATFORMS_SHOWN}] AS platforms,
              v.versions, v.total, hosts.names AS server_names
         FROM found f LEFT JOIN versions v ON v.software_id = f.software_id LEFT JOIN hosts ON hosts.software_id = f.software_id GROUP BY f.software_id, v.versions, v.total, hosts.names`,
      [tenantId, rows.map(({ id }) => id)],
    );
    const seen = new Map(versions.map((row) => [row.software_id, row]));
    const unreadable = await this.unreadableVersions(rows, (id) => (seen.get(id)?.versions ?? []).flatMap(({ version }) => version ?? []), opts);
    return rows.map((row) => {
      const suggested = suggestedChoice(row, show);
      const candidates = suggestedFirst(row.candidates, suggested, targetKey).flatMap((target) => { const shown = show(target); return shown ? [{ target, shown }] : []; });
      const shown = candidates.flatMap(({ target, shown: one }): ShownCandidate[] => ('withheld' in one ? [] : [{
        ...one, choice: targetKey(target), ...factsOf(row, show.names(target)), ...cvesOf(cves, target),
      }]));
      const target = row.target ? show(row.target) : null;
      // Why is free text: it may name the application the reader does not see.
      const hidden = [target, ...candidates.map((item) => item.shown)].some((item) => !!item && 'withheld' in item);
      return {
        id: row.id, publisher: shownPublisher(row.publisher, row.package_format), name: row.name, sources: seen.get(row.id)?.sources ?? [], state: row.state, type: row.type, reason: row.reason,
        decided_by: row.decided_as ?? 'rule', decided_at: row.decided_at, decided_by_name: row.decided_by_name, decision_note: hidden || (row.suggested && !suggested) ? null : row.decision_note, for_person: row.for_person, target, suggested,
        candidates: shown, candidates_withheld: candidates.length - shown.length, servers: row.servers, server_names: seen.get(row.id)?.server_names ?? [], versions: (seen.get(row.id)?.versions ?? []).map((item) => (item.version && unreadable(row.id, item.version) ? { ...item, unreadable: true } : item)), versions_total: seen.get(row.id)?.total ?? 0, platforms: seen.get(row.id)?.platforms ?? [],
        fills: numbersOf(row.fills), pending: row.pending, written: row.written, servers_to_decide: row.servers_to_decide, ...cvesOf(cves, leadOf(row)), to_confirm: row.package_format !== null,
      };
    });
  }

  /** Which texts say no version (`latest`): no digit, and no version of what the software is, or would be, has that name (`versionRead`). */
  private async unreadableVersions(rows: readonly SoftwareRow[], versionsOf: (id: string) => string[], { manager: mg, tenantId }: InventoryOpts): Promise<(id: string, version: string) => boolean> {
    const targets = rows.filter(({ id }) => versionsOf(id).some((version) => !/\d/.test(version))).flatMap((row) => { const target = leadOf(row); return target ? [{ id: row.id, target }] : []; });
    const technologies = targets.flatMap(({ id, target }) => (target.kind === 'technology' ? [{ id, technology: target.id }] : []));
    const keys = targets.flatMap(({ target }) => (target.kind === 'catalog' ? [target.key] : []));
    const labels: Array<{ technology_id: string; label: string }> = technologies.length === 0 ? [] : await mg.query(
      `SELECT technology_id, label FROM technology_versions WHERE tenant_id = $1 AND technology_id = ANY($2::uuid[]) AND label !~ '[0-9]'`, [tenantId, technologies.map(({ technology }) => technology)],
    );
    const products = keys.length > 0 ? await this.catalog.effectiveProducts(mg, Array.from(new Set(keys))) : new Map();
    const named = new Map(targets.map(({ id, target }) => [id, target.kind === 'technology' ? labels.filter(({ technology_id }) => technology_id === target.id)
      : target.kind === 'catalog' ? products.get(target.key)?.versions ?? [] : []]));
    // One that names a version counts for nothing on a server whose link has a number (`planGroup`).
    const ignored: Array<{ key: string }> = technologies.length === 0 ? [] : await mg.query(
      `SELECT DISTINCT i.software_id || '|' || i.version AS key
         FROM unnest($2::uuid[], $3::uuid[]) AS w(software_id, technology_id)
         JOIN inventory_installations i ON i.tenant_id = $1 AND i.software_id = w.software_id AND i.missing_since IS NULL AND i.version <> '' AND i.version !~ '[0-9]'
         JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id AND h.state = 'linked'
         JOIN asset_technologies at ON at.tenant_id = i.tenant_id AND at.asset_id = h.asset_id AND at.technology_id = w.technology_id AND (i.link_id IS NULL OR i.link_id = at.id)
         LEFT JOIN technology_versions v ON v.tenant_id = at.tenant_id AND v.id = at.technology_version_id
        WHERE at.installed_version IS NOT NULL OR v.label ~ '[0-9]'`,
      [tenantId, technologies.map(({ id }) => id), technologies.map(({ technology }) => technology)],
    );
    const beside = new Set(ignored.map(({ key }) => key));
    return (id, version) => !/\d/.test(version) && (beside.has(`${id}|${version}`) || !isVersionName(named.get(id) ?? [], version));
  }

  private async showServers(rows: readonly ServerRow[], opts: InventoryOpts, updates: ReadonlyMap<string, ServerUpdate> | null = null) {
    const candidates = await this.recordFacts(rows, opts);
    const installed = await this.installedOn(rows, opts);
    const netbox = await this.knownToNetbox(rows, opts);
    const people = await this.peopleOf(rows, opts);
    return rows.map((row) => {
      const suggested = suggestedRecord(row, candidates.get(row.id)!)?.choice ?? null;
      return {
        id: row.id, source: row.source, external_id: row.external_id, name: row.name, fqdn: row.observed.fqdn, serial: row.observed.serial, kind: row.observed.kind, os: row.observed.os,
        state: row.state, reason: row.reason, decided_by: row.proposal.by, decided_by_name: people.get(row.proposal.person ?? '') ?? null, decision_note: row.proposal.suggested && !suggested ? null : row.proposal.note ?? null, for_person: serverForPerson(row), suggested,
        asset: row.asset_id ? { id: row.asset_id, reference: row.asset_reference, name: row.asset_name } : null,
        proposal: row.state === 'ready' ? { action: row.proposal.action, ...(row.proposal.asset ? { asset: row.proposal.asset } : {}) } : null,
        place: row.observed.place ?? null,
        candidates: suggestedFirst(candidates.get(row.id)!, suggested, ({ choice }) => choice), software: installed(row.id).software, pending: installed(row.id).pending, missing_since: row.proposal.missing_since ?? null,
        netbox: netbox(row),
        ...(updates ? { updates: updates.get(row.id) ?? null } : {}),
      };
    });
  }

  /** The names of the people who decided on these machines, by their id. */
  private async peopleOf(rows: readonly ServerRow[], { manager: mg, tenantId }: InventoryOpts): Promise<Map<string, string | null>> {
    const ids = Array.from(new Set(rows.flatMap(({ proposal }) => proposal.person ?? [])));
    const people: Array<{ id: string; name: string | null }> = ids.length === 0 ? [] : await mg.query(
      `SELECT u.id, ${PERSON} AS name FROM users u WHERE u.tenant_id = $1 AND u.id = ANY($2::uuid[])`, [tenantId, ids],
    );
    return new Map(people.map(({ id, name }) => [id, name]));
  }

  /**
   * Whether Netbox has each machine too, by the record it has or may be, else by its name: null when
   * Netbox is not connected. A machine it does not know, or no longer, is worth a look before it is added.
   */
  private async knownToNetbox(rows: readonly ServerRow[], { manager: mg, tenantId }: InventoryOpts): Promise<(row: ServerRow) => 'seen' | 'missing' | 'unknown' | null> {
    const [{ connected }] = rows.length === 0 ? [{ connected: false }] : await mg.query(`SELECT ${netboxReadSql('$1')} AS connected`, [tenantId]);
    if (!connected) return () => null;
    const recordsOf = (row: ServerRow) => (row.asset_id ? [row.asset_id] : row.candidate_asset_ids);
    const known: Array<{ asset_id: string | null; name: string | null; missing: boolean }> = await mg.query(
      `SELECT asset_id, lower(external_name) AS name, state = 'missing' AS missing FROM asset_external_links
        WHERE tenant_id = $1 AND source = 'netbox' AND (asset_id = ANY($2::uuid[]) OR (asset_id IS NULL AND lower(external_name) = ANY($3::text[])))`,
      [tenantId, rows.flatMap(recordsOf), rows.map(({ name }) => name.toLowerCase())],
    );
    return (row) => {
      const own = known.filter(({ asset_id, name }) => (asset_id ? recordsOf(row).includes(asset_id) : !row.asset_id && name === row.name.toLowerCase()));
      return own.length === 0 ? 'unknown' : own.every(({ missing }) => missing) ? 'missing' : 'seen';
    };
  }

  /** The records each machine may be, with what tells them apart, and whether another machine of its source has one or would. */
  private async recordFacts(rows: readonly ServerRow[], { manager: mg, tenantId }: InventoryOpts) {
    const ids = Array.from(new Set(rows.flatMap((row) => row.candidate_asset_ids)));
    const assets: Array<{ id: string; reference: string | null; name: string; hostname: string | null; fqdn: string | null; status: string; serial: string | null }> = ids.length === 0 ? [] : await mg.query(
      `SELECT a.id, a.asset_reference AS reference, a.name, a.hostname, a.fqdn, a.status, hw.serial_number AS serial
         FROM assets a LEFT JOIN asset_hardware_info hw ON hw.tenant_id = a.tenant_id AND hw.asset_id = a.id
        WHERE a.tenant_id = $1 AND a.id = ANY($2::uuid[]) AND NOT a.is_cluster`,
      [tenantId, ids],
    );
    // Read once for all: one look-up per record would cost their number times the machines'.
    const claims: Array<{ id: string; source: string; asset_id: string }> = ids.length === 0 ? [] : await mg.query(
      `SELECT c.* FROM (SELECT h.id, h.source, COALESCE(h.asset_id::text, h.proposal->>'asset_id', CASE WHEN h.proposal->>'reason' = 'record_taken' THEN h.candidate_asset_ids[1]::text END) AS asset_id
                          FROM asset_external_links h WHERE h.tenant_id = $1 AND h.observed IS NOT NULL) c
        WHERE c.asset_id = ANY($2::text[])`,
      [tenantId, ids],
    );
    const machines = new Map<string, Array<{ id: string; source: string }>>();
    for (const claim of claims) machines.set(claim.asset_id, [...(machines.get(claim.asset_id) ?? []), claim]);
    const systems = await this.operatingSystems.labelsOf(mg, tenantId, ids);
    const byId = new Map(assets.map((row) => [row.id, row]));
    const same = (left: string | null, right: string | null) => (left && right ? left.trim().toLowerCase() === right.trim().toLowerCase() : null);
    const full = (name: string | null) => (name?.includes('.') ? name : null);
    return new Map(rows.map((row) => [row.id, row.candidate_asset_ids.flatMap((id) => {
      const asset = byId.get(id);
      return !asset ? [] : [{
        choice: `asset:${id}`, id, reference: asset.reference, name: asset.name, operating_system: systems.get(id) ?? null, retired: asset.status === 'retired',
        same_serial: same(usableSerial(row.observed.serial), usableSerial(asset.serial)), same_fqdn: same(full(row.observed.fqdn ?? row.name), full(asset.fqdn)),
        same_name: [asset.name, asset.hostname].some((name) => same(row.name, name)), taken: (machines.get(id) ?? []).some((claim) => claim.source === row.source && claim.id !== row.id),
      }];
    })]));
  }

  /** The names of technologies and applications, read once: an application the person does not read has none. */
  private async assetsById(ids: readonly string[], mg: EntityManager, tenantId: string) {
    const rows: Array<{ id: string; reference: string | null; name: string }> = await mg.query(
      `SELECT id, asset_reference AS reference, name FROM assets WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, ids],
    );
    return new Map(rows.map((row) => [row.id, row]));
  }

  private async presenter(targets: readonly SoftwareTarget[], mg: EntityManager, tenantId: string, rights: ApplicationRights) {
    const ids = (kind: 'technology' | 'application') => Array.from(new Set(targets.flatMap((target) => (target.kind === kind ? [target.id] : []))));
    const technologies: Array<{ id: string; kind: RecordKind; item_number: number; name: string; editor: string | null; cve_names: unknown }> = await mg.query(
      `SELECT id, kind, item_number, name, editor, cve_names FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)} AND id = ANY($2::uuid[])`, [tenantId, ids('technology')],
    );
    const byId = new Map(technologies.map((row) => [row.id, row]));
    const wanted = ids('application');
    const kept = new Set((wanted.length === 0 ? [] : await mg.query(`SELECT id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, wanted]) as Array<{ id: string }>).map(({ id }) => id));
    const applications = await rights.named(wanted);
    const keys = targets.flatMap((target) => (target.kind === 'catalog' ? [target.key] : []));
    const products = keys.length > 0 ? await this.catalog.effectiveProducts(mg, keys) : new Map();
    /** A target as its reader may see it; null when its record is gone. */
    const show = (target: SoftwareTarget): ShownTarget | null => {
      if (target.kind === 'technology') {
        const row = byId.get(target.id);
        return row ? { kind: 'technology', as: row.kind, id: target.id, reference: softwareReference(row.kind, row.item_number), name: row.name, editor: row.editor } : null;
      }
      if (target.kind === 'application') return kept.has(target.id) ? shownApplication(applications.get(target.id)) : null;
      return target.kind === 'new_application' ? target : { ...target, as: target.as ?? 'technology' };
    };
    /** The names a target bears, those of CVE.org included. */
    const names = (target: SoftwareTarget): ProductName[] => {
      if (target.kind === 'application') return [{ vendor: null, product: applications.get(target.id)?.name ?? '' }];
      const row = target.kind === 'technology' ? byId.get(target.id) : target.kind === 'catalog' ? products.get(target.key) ?? target : target;
      if (!row) return [];
      return [{ vendor: row.editor, product: row.name }, ...(target.kind === 'cve_name' ? [target] : publishedNames((row as { cve_names?: unknown }).cve_names))];
    };
    return Object.assign(show, { names });
  }

  /** The CVE published on each product, whatever the version, by the names it carries on CVE.org (`targetKey` → counts). */
  private async knownCves({ manager: mg, tenantId }: InventoryOpts, targets: readonly SoftwareTarget[]): Promise<Map<string, CveCount>> {
    if (!cveListEnabled() || targets.length === 0) return new Map();
    const wanted = new Map(targets.map((target) => [targetKey(target), target]));
    const all = Array.from(wanted.values());
    const technologies: Array<{ id: string; cve_names: unknown }> = await mg.query(
      `SELECT id, cve_names FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)} AND id = ANY($2::uuid[])`, [tenantId, all.flatMap((target) => (target.kind === 'technology' ? [target.id] : []))],
    );
    const held = new Map(technologies.map((row) => [row.id, row.cve_names]));
    const products = await this.catalog.effectiveProducts(mg, all.flatMap((target) => (target.kind === 'catalog' ? [target.key] : [])));
    const names = Array.from(wanted).flatMap(([id, target]) => {
      const list = target.kind === 'cve_name' ? [target] : publishedNames(target.kind === 'technology' ? held.get(target.id) : target.kind === 'catalog' ? products.get(target.key)?.cve_names : null);
      return list.map(({ vendor, product }) => ({ id, vendor: cveNameKey(vendor ?? ''), product: cveNameKey(product) }));
    });
    if (names.length === 0) return new Map();
    const counts: Array<{ id: string } & CveCount> = await mg.query(
      `SELECT n.id, count(DISTINCT a.cve_id)::int AS cves, count(DISTINCT a.cve_id) FILTER (WHERE ${exploitedSql('c')})::int AS exploited FROM unnest($1::text[], $2::text[], $3::text[]) AS n(id, vendor, product)
         JOIN vulnerability_cve_affected a ON a.vendor_key = n.vendor AND a.product_key = n.product
         JOIN vulnerability_cve_records r ON r.cve_id = a.cve_id AND r.state = 'published'
         LEFT JOIN vulnerability_cves c ON c.cve_id = a.cve_id GROUP BY n.id`,
      [names.map((name) => name.id), names.map((name) => name.vendor), names.map((name) => name.product)],
    );
    const found = new Map(counts.map(({ id, ...count }) => [id, count]));
    return new Map(names.map(({ id }) => [id, found.get(id) ?? { cves: 0, exploited: 0 }]));
  }

  /** What a person chose, checked: a product that exists, an application they may write. */
  private async targetOf(value: unknown, opts: InventoryOpts, rights: ApplicationRights): Promise<SoftwareTarget> {
    const { manager: mg, tenantId } = opts;
    const given = (value ?? {}) as Record<string, unknown>;
    const technologyNamed = async (where: string, wanted: string): Promise<SoftwareTarget | null> => {
      const [row]: Array<{ id: string }> = await mg.query(`SELECT id FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)} AND ${where}`, [tenantId, wanted]);
      return row ? { kind: 'technology', id: row.id } : null;
    };
    if (given.kind === 'technology') {
      const found = UUID_RE.test(String(given.id)) ? await technologyNamed('id = $2::uuid', String(given.id)) : null;
      if (!found) throw new NotFoundException('Technology not found');
      return found;
    }
    const as = oneOf(given.as, RECORD_KINDS, 'target.as');
    const typed = (product: SoftwareProduct): SoftwareTarget => asKind(product, as ?? 'technology');
    if (given.kind === 'catalog') {
      const product = await this.productGiven(given, opts);
      return await technologyNamed('catalog_key = $2', product.kind === 'catalog' ? product.key : '') ?? typed(product);
    }
    if (given.kind === 'cve_name') {
      const product = await this.productGiven(given, opts);
      const offer = product.kind === 'cve_name' ? await this.cveNames.offer(mg, tenantId, product) : null;
      return offer?.technology ? { kind: 'technology', id: offer.technology.id } : typed(product);
    }
    if (given.kind === 'new') {
      const product = await this.productGiven(given, opts);
      return await technologyNamed('lower(name) = lower($2)', product.name) ?? typed(product);
    }
    const product = given.product == null ? {} : { product: await this.productGiven(given.product as Record<string, unknown>, opts) };
    if (given.kind === 'new_application') {
      const name = boundedText(given.name, INVENTORY_LIMITS.publisher);
      if (!name) throw new BadRequestException('A name is required.');
      if (!rights.write) throw moduleRightRequired('applications', 'member', 'You cannot create an application.');
      const known = (await applicationsNamed(mg, tenantId, [name], rights)).get(foldKey(name));
      return known ? { kind: 'application', id: known, ...product } : { kind: 'new_application', name, editor: boundedText(given.editor, INVENTORY_LIMITS.publisher), ...product };
    }
    if (given.kind === 'application') {
      const id = String(given.id ?? '');
      if (!UUID_RE.test(id) || !(await rights.named([id])).has(id)) throw new NotFoundException('Application not found');
      if (!rights.write) throw moduleRightRequired('applications', 'member', 'You cannot change the servers of an application.');
      return { kind: 'application', id, ...product };
    }
    throw new BadRequestException("target.kind must be 'technology', 'catalog', 'cve_name', 'new', 'new_application' or 'application'.");
  }

  /** A product a person names, checked where it comes from: the catalog, CVE.org, or a name alone. */
  private async productGiven(given: Record<string, unknown>, { manager: mg, tenantId }: InventoryOpts): Promise<SoftwareProduct> {
    if (given.kind === 'catalog') {
      const key = String(given.key ?? '');
      const product = (await this.catalog.effectiveProducts(mg, [key])).get(key);
      if (!product) throw new NotFoundException('Catalog entry not found');
      return { kind: 'catalog', key, name: product.name, editor: product.editor };
    }
    if (given.kind === 'cve_name') {
      const offer = await this.cveNames.offer(mg, tenantId, { vendor: given.vendor, product: given.product });
      if (!offer) throw new NotFoundException('No CVE is published under this name');
      return { kind: 'cve_name', vendor: offer.vendor, product: offer.product, name: offer.name, editor: offer.editor };
    }
    if (given.kind !== 'new') throw new BadRequestException("A product is of kind 'catalog', 'cve_name' or 'new'.");
    const name = boundedText(given.name, INVENTORY_LIMITS.publisher);
    if (!name) throw new BadRequestException('A name is required.');
    return { kind: 'new', name, editor: boundedText(given.editor, INVENTORY_LIMITS.publisher) };
  }

  /** What a server record needs and no inventory says. */
  private async newAssetOf(value: unknown, opts: InventoryOpts, createsSites: boolean): Promise<NonNullable<Proposal['asset']>> {
    const { manager: mg, tenantId } = opts;
    const given = (value ?? {}) as Record<string, unknown>;
    const kind = String(given.kind ?? '');
    const environment = String(given.environment ?? '');
    const { serverKinds } = await this.itOps.getSettings(tenantId, { manager: mg });
    if (!serverKinds.some(({ code }) => code === kind)) throw new BadRequestException('asset.kind is not a type of asset of this workspace.');
    if (!(ENVIRONMENTS as readonly string[]).includes(environment)) throw new BadRequestException('asset.environment is not an environment.');
    return onSite({ kind, environment }, await this.siteAnswerOf(given, opts, createsSites));
  }

  /** A site as a person gives it: one of the workspace, or one to create with the rest, which is the one that has its name already. */
  private async siteAnswerOf(value: unknown, { manager: mg, tenantId }: InventoryOpts, createsSites: boolean): Promise<SiteAnswer> {
    const { location_id, new_location } = (value ?? {}) as { location_id?: unknown; new_location?: unknown };
    const { byId, named } = await sitesOf(mg, tenantId, 'file');
    if (location_id != null || new_location == null) {
      if (!byId.has(String(location_id))) throw new BadRequestException('location_id is not a location of this workspace.');
      return { location_id: String(location_id) };
    }
    const given = new_location as Partial<Record<keyof NewSite, unknown>>;
    const name = boundedText(given.name, INVENTORY_LIMITS.host);
    if (!name) throw new BadRequestException('new_location.name is required.');
    const known = named(name);
    if (known) return { location_id: known.id };
    // One already asked for by somebody who may create it stays with its servers, whoever changes the rest.
    const [asked] = createsSites ? [true] : await mg.query(
      `SELECT 1 FROM asset_external_links WHERE tenant_id = $1 AND lower(btrim(proposal->'asset'->'new_location'->>'name')) = lower($2) LIMIT 1`, [tenantId, name]);
    if (!asked) throw moduleRightRequired('locations', 'member');
    const { hostingTypes } = await this.itOps.getSettings(tenantId, { manager: mg });
    return { new_location: { name, hosting_type: resolveOfferedCatalogCode(String(given.hosting_type ?? ''), hostingTypes, { what: 'hosting type', list: 'hostingTypes' }) } };
  }

  private async recordRefusal(assetId: string, row: ServerRow, { manager: mg, tenantId }: InventoryOpts): Promise<string | null> {
    const [asset]: Array<{ is_cluster: boolean; taken: boolean }> = await mg.query(
      `SELECT a.is_cluster, EXISTS (SELECT 1 FROM asset_external_links h WHERE h.tenant_id = $1 AND h.source = $3 AND h.observed IS NOT NULL AND h.id <> $4
                AND ((h.state = 'linked' AND h.asset_id = a.id) OR (h.state = 'ambiguous' AND h.proposal->>'by' = 'person' AND h.proposal->>'asset_id' = a.id::text))) AS taken
         FROM assets a WHERE a.tenant_id = $1 AND a.id = $2`,
      [tenantId, assetId, row.source, row.id],
    );
    return !asset ? 'asset_not_found' : asset.is_cluster ? 'asset_is_cluster' : asset.taken ? 'record_taken' : null;
  }

  /** Lets go of what was written for the software when it now becomes something else. The links stay, and are signalled (`link_left`): says how many the inventory follows no more. An exact number filled for it on the link of somebody else is emptied again. */
  private async detachSoftware(mg: EntityManager, tenantId: string, ids: readonly string[], opts: InventoryOpts = { manager: mg, tenantId }): Promise<number> {
    const [{ left, others }] = await withoutNestedLoops<Array<{ left: number; others: string[] }>>(mg,
      `WITH held AS MATERIALIZED (
         SELECT i.id, i.link_id FROM inventory_installations i JOIN inventory_software s ON s.tenant_id = i.tenant_id AND s.id = i.software_id
           LEFT JOIN ${TRACKED('$1')} own ON own.application_id = s.application_id
          WHERE i.tenant_id = $1 AND i.software_id = ANY($2::uuid[])
            AND (i.link_id IS NOT NULL OR i.assignment_id IS NOT NULL OR i.applied_version IS NOT NULL)
            AND (i.link_id IS NOT NULL OR i.assignment_id IS NOT NULL OR split_part(i.applied_to, '|', 2) IS DISTINCT FROM s.target_kind || ':' || COALESCE(s.technology_id, s.application_id))
            AND (i.assignment_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM asset_technologies at WHERE at.tenant_id = i.tenant_id AND at.id = i.link_id AND at.technology_id = COALESCE(s.technology_id, own.technology_id)))
            AND NOT EXISTS (SELECT 1 FROM app_asset_assignments aa JOIN app_instances ai ON ai.tenant_id = aa.tenant_id AND ai.id = aa.app_instance_id
                             WHERE aa.tenant_id = i.tenant_id AND aa.id = i.assignment_id AND ai.application_id = s.application_id)),
       gone AS (UPDATE inventory_installations i SET ${LET_GO} FROM held WHERE i.tenant_id = $1 AND i.id = held.id)
       SELECT count(*) FILTER (WHERE at.source = $3)::int AS left, COALESCE(array_agg(at.id::text) FILTER (WHERE at.source <> $3), '{}') AS others FROM asset_technologies at
        WHERE at.tenant_id = $1 AND at.id IN (SELECT link_id FROM held)
          AND NOT EXISTS (SELECT 1 FROM inventory_installations o WHERE o.tenant_id = $1 AND o.link_id = at.id AND o.missing_since IS NULL AND o.id NOT IN (SELECT id FROM held))`,
      [tenantId, ids, INVENTORY_LINK_SOURCE],
    );
    await this.applying.giveNumbersBack(others, opts);
    return left;
  }

  private async softwareChanged(before: readonly SoftwareRow[], ids: readonly string[], skipped: Array<{ id: string; reason: string }>, opts: InventoryOpts, rights: ApplicationRights) {
    const rows = ids.length > 0 ? await this.software(opts, { ids }) : [];
    const old = new Map(before.map((row) => [row.id, row]));
    await writeAuditLogs(opts.manager, rows.map((row) => ({
      table: 'inventory_software', recordId: row.id, action: 'update', before: auditedSoftware(old.get(row.id)!), after: auditedSoftware(row), userId: opts.userId ?? null, ...opts.audit,
    })));
    return { updated: rows.length, skipped, items: await this.showSoftware(rows, opts, rights) };
  }

  /** Writes what becomes of the machines; one already applied leaves its record, whose links stay and are signalled. */
  private async serversChanged(asked: readonly ServerChange[], skipped: Array<{ id: string; reason: string }>, opts: InventoryOpts, displaced: readonly ServerChange[] = []) {
    const changes = [...displaced, ...asked];
    const { manager: mg, tenantId } = opts;
    // The same record again changes nothing for a machine that has it.
    const moved = changes.filter(({ row, proposal }) => !(row.state === 'applied' && proposal.action === 'link' && proposal.asset_id === row.asset_id));
    const ids = moved.map(({ row }) => row.id);
    const [{ left }]: Array<{ left: number }> = await mg.query(
      `SELECT count(*)::int AS left FROM asset_external_links h JOIN asset_technologies at ON at.tenant_id = h.tenant_id AND at.asset_id = h.asset_id AND at.source = $3 AND at.source_ref = h.source
        WHERE h.tenant_id = $1 AND h.id = ANY($2::uuid[])`,
      [tenantId, ids, INVENTORY_LINK_SOURCE],
    );
    if (ids.length > 0) {
      for (const source of INVENTORY_SOURCES) {
        await this.applying.giveNumbersBack(moved.filter(({ row }) => row.source === source).flatMap(({ row }) => Array.from(filledNumbers(row.proposal.filled ?? []).keys())), opts, source);
      }
      await mg.query(
        `UPDATE asset_external_links h SET state = CASE WHEN w.proposal->>'action' = 'set_aside' THEN 'ignored' ELSE 'ambiguous' END, asset_id = NULL, proposal = w.proposal,
                candidate_asset_ids = CASE WHEN w.candidates IS NULL THEN h.candidate_asset_ids ELSE ARRAY(SELECT jsonb_array_elements_text(w.candidates)::uuid) END, updated_at = now()
           FROM jsonb_to_recordset($2::jsonb) AS w(id uuid, proposal jsonb, candidates jsonb) WHERE h.tenant_id = $1 AND h.id = w.id`,
        [tenantId, JSON.stringify(moved.map(({ row, proposal, candidates }) => ({ id: row.id, proposal: withAnswers(row, proposal), candidates })))],
      );
      await mg.query(
        `UPDATE inventory_installations i SET ${LET_GO} WHERE tenant_id = $1 AND host_id = ANY($2::uuid[])
            AND (link_id IS NOT NULL OR assignment_id IS NOT NULL OR applied_version IS NOT NULL)`,
        [tenantId, ids],
      );
    }
    const rows = await this.servers(opts, changes.map(({ row }) => row.id));
    const old = new Map(changes.map(({ row }) => [row.id, row]));
    await writeAuditLogs(mg, rows.map((row) => ({
      table: 'inventory_servers', recordId: row.id, action: 'update', before: auditedServer(old.get(row.id)!), after: auditedServer(row), userId: opts.userId ?? null, ...opts.audit,
    })));
    const answered = rows.filter((row) => asked.some((change) => change.row.id === row.id));
    return { updated: answered.length, skipped, items: await this.showServers(answered, opts), left_links: left };
  }

  private async history(table: string, id: string, { manager: mg, tenantId }: InventoryOpts, rights: ApplicationRights, withheld = false) {
    const rows: Array<{ at: Date; by: string | null; before: Record<string, any> | null; after: Record<string, any> | null }> = await mg.query(
      `SELECT l.created_at AS at, ${PERSON} AS by, l.before_json AS before, l.after_json AS after
         FROM audit_log l LEFT JOIN users u ON u.tenant_id = l.tenant_id AND u.id = l.user_id
        WHERE l.tenant_id = $1 AND l.table_name = $2 AND l.record_id = $3 ORDER BY l.created_at DESC, l.id DESC LIMIT ${HISTORY}`,
      [tenantId, table, id],
    );
    const targets = (value: Record<string, any> | null): SoftwareTarget[] => [
      ...(value?.technology_id ? [{ kind: 'technology' as const, id: value.technology_id as string }] : []), ...(value?.application_id ? [{ kind: 'application' as const, id: value.application_id as string }] : []),
    ];
    const sides = rows.flatMap((row) => [row.before, row.after]);
    const show = await this.presenter(sides.flatMap(targets), mg, tenantId, rights);
    const assets = await this.assetsById(sides.flatMap((value) => value?.asset_id ?? []), mg, tenantId);
    const hidden = withheld || sides.flatMap(targets).some((target) => { const shown = show(target); return !!shown && 'withheld' in shown; });
    const said = (value: Record<string, any> | null) => {
      if (!value) return null;
      if (table === 'inventory_servers') {
        return { state: value.state, number: value.external_number ?? null, asset: value.asset_id ? assets.get(value.asset_id) ?? null : null, kind: value.kind, environment: value.environment, location_id: value.location_id, decided_by: value.decision_maker, note: value.decision_note };
      }
      const [target] = targets(value);
      return { state: value.state, target: target ? show(target) : value.product ? { kind: 'product' as const, name: value.product as string } : null, decided_by: value.decision_maker, note: hidden ? null : value.decision_note };
    };
    return rows.map((row) => ({ at: row.at, by: row.by, before: said(row.before), after: said(row.after) }));
  }
}

/** The exact numbers Apply fills for a software, each with its servers: the first ones, and how many. */
function numbersOf(fills: NumbersToFill): { items: Array<{ number: string; servers: number }>; total: number } {
  const servers = new Map<string, Set<string>>();
  for (const { number, host_id } of fills) servers.set(number, (servers.get(number) ?? new Set()).add(host_id));
  const items = Array.from(servers, ([number, { size }]) => ({ number, servers: size })).sort((a, b) => b.servers - a.servers || (a.number < b.number ? -1 : 1));
  return { items: items.slice(0, VERSIONS_SHOWN), total: items.length };
}

const suggestedWanted = (query: Record<string, unknown>): boolean => oneOf(query.suggested == null ? null : String(query.suggested), ['true', 'false'], 'suggested') === 'true';
/** Kad's suggestion for a software, as long as it holds for its reader: `set_aside`, or a candidate that is still there and that they may see. */
function suggestedChoice(row: SoftwareRow, show: (target: SoftwareTarget) => ShownTarget | null): string | null {
  const choice = row.state === 'to_decide' ? row.suggested?.choice : null;
  if (!choice || choice === SET_ASIDE) return choice ?? null;
  if (choice === NEW_UTILITY) return row.candidates.length === 0 ? choice : null;
  const target = row.candidates.find((candidate) => targetKey(candidate) === choice);
  const shown = target && show(target);
  return shown && !('withheld' in shown) ? choice : null;
}
/** A record a machine may be, that nothing contradicts and no other machine has. */
const isFree = (record: { taken: boolean; retired: boolean; same_serial: boolean | null; same_fqdn: boolean | null }): boolean =>
  !record.taken && !record.retired && record.same_serial !== false && record.same_fqdn !== false;
/** The record Kad suggests for a machine, as long as it could still be this one. */
const suggestedRecord = <T extends { choice: string } & Parameters<typeof isFree>[0]>(row: ServerRow, records: readonly T[]): T | null =>
  (row.state === 'to_decide' && !serverForPerson(row) ? records.find((record) => record.choice === row.proposal.suggested?.choice && isFree(record)) ?? null : null);
/** The candidates, the one Kad suggests first. */
const suggestedFirst = <T>(items: readonly T[], suggested: string | null, choiceOf: (item: T) => string): T[] =>
  (suggested ? [...items].sort((a, b) => Number(choiceOf(b) === suggested) - Number(choiceOf(a) === suggested)) : [...items]);
/** The person saw another proposal than the one the row has now. */
const changedSince = (choices: unknown, id: string, proposed: string): boolean => {
  const seen = (choices as Record<string, unknown> | null | undefined)?.[id];
  return typeof seen === 'string' && seen !== proposed;
};

const isApplication = (target: SoftwareTarget): target is Extract<SoftwareTarget, { kind: 'application' | 'new_application' }> => target.kind === 'application' || target.kind === 'new_application';
/** The record a question without a product becomes, once a person says it is a utility. */
const newUtility = (row: Pick<SoftwareRow, 'name' | 'publisher' | 'package_format'>): SoftwareTarget => ({ kind: 'new', name: row.name, editor: shownPublisher(row.publisher, row.package_format), as: 'utility' });
/** What Kad chose, as the type he gives it: a record of the workspace keeps its own, a shipped rule is not discussed, and an application is only made for somebody who may. */
function typedAs(target: SoftwareTarget, type: SoftwareType | undefined, { name }: Pick<SoftwareRow, 'name'>, own: SoftwareProduct, rights: ApplicationRights): SoftwareTarget {
  if (target.kind === 'application') return target.product ? target : { ...target, product: own };
  const product = productOf(target);
  if (!product || !type || target.kind === 'new_application' || typeRuleFor(product.name) || typeRuleFor(name)) return target;
  if (type !== 'application') return asKind(product, type);
  return rights.write ? { kind: 'new_application', name: product.name, editor: product.editor, product } : target;
}
/** The keys of a target in one order: `jsonb` gives them in its own. */
const sorted = (target: SoftwareTarget | null): unknown => (target ? Object.entries(target).filter(([, value]) => value !== undefined).map(([key, value]) => [key, value && typeof value === 'object' ? Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)) : value]).sort(([a], [b]) => (a! < b! ? -1 : 1)) : null);
/** The systems of the workstations left aside, as a person names them (`Windows 11`), each once. */
const systemsOf = (rows: ReadonlyArray<{ os: ObservedHost['os'] | null }>): string[] => Array.from(new Set(rows.flatMap(({ os }) => (os?.name ? operatingSystemOf(os)?.label ?? [] : [])))).sort();

/** The product a row is counted for: what it becomes, or what an application follows, what Kad suggests, or its first candidate that is no application. */
const leadOf = (row: SoftwareRow): SoftwareTarget | null => (row.target && isApplication(row.target) ? productOf(row.target) : null) ?? row.target ?? suggestedFirst(row.candidates, row.suggested?.choice ?? null, targetKey).find(({ kind }) => kind !== 'application') ?? null;
type CveCount = { cves: number; exploited: number };
const cvesOf = (counts: ReadonlyMap<string, CveCount>, target: SoftwareTarget | null): { known_cves: number | null; known_exploited: number | null } => {
  const count = target ? counts.get(targetKey(target)) : undefined;
  return { known_cves: count?.cves ?? null, known_exploited: count?.exploited ?? null };
};

const publishedNames = (names: unknown): Array<{ vendor: string | null; product: string }> =>
  (Array.isArray(names) ? names : []).filter((name) => typeof name?.product === 'string').map(({ vendor, product }) => ({ vendor: vendor == null ? null : String(vendor), product }));

const serverForPerson = (row: ServerRow): boolean => !!row.proposal.for_person || row.proposal.by === 'person' || SERVER_FOR_PERSON.includes(row.reason);

function answersOf(given: readonly KadAnswer[] = []): Map<string, KadAnswer> {
  if (!Array.isArray(given) || given.length > DECIDE_MAX) throw new BadRequestException(`At most ${DECIDE_MAX} answers at a time.`);
  return new Map(given.map(({ id, choice, why, suggested, type }) => {
    const note = noteOf(why);
    if (!UUID_RE.test(String(id)) || !note) throw new BadRequestException('Each answer has an id, a choice and its reason.');
    return [String(id), { id: String(id), choice: String(choice), why: note, ...(SOFTWARE_TYPES.includes(type as SoftwareType) ? { type } : {}), ...(suggested ? { suggested: { choice: String(suggested.choice), doubt: String(suggested.doubt) } } : {}) }];
  }));
}

/** A person's name, as the lists show it. */
const PERSON = `NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '')`;

export const shownApplication = (row: NamedApplication | undefined): ShownTarget => (row ? { kind: 'application', ...row } : { kind: 'application', withheld: true });

const countsOf = ({ servers, completed, identified, updated, retired, technologies, utilities, versions, links, operating_systems, applications, waiting, differences, refused, locations }: Record<string, any>) => ({
  locations_created: locations?.created ?? 0,
  servers_created: servers?.created ?? 0, servers_linked: servers?.linked ?? 0, servers_completed: completed?.servers ?? 0, records_completed: identified?.records ?? 0, servers_updated: updated?.servers ?? 0, servers_retired: retired?.servers ?? 0, technologies: technologies?.created ?? 0, utilities: utilities?.created ?? 0, versions: versions?.created ?? 0,
  links_created: links?.created ?? 0, links_updated: links?.updated ?? 0, links_removed: links?.removed ?? 0, operating_systems: operating_systems?.written ?? 0, applications: applications?.assigned ?? 0, applications_created: applications?.created ?? 0, deployments: applications?.deployments?.created ?? 0,
  waiting: waiting?.installations ?? 0, differences: differences ?? 0, refused: refused?.total ?? 0,
});

type OfApplication = { application: { kind: 'application'; id: string } | Extract<SoftwareTarget, { kind: 'new_application' }>; deployment_name?: string | null };
type Named = { applications: { items: OfApplication[]; deployments?: { items: OfApplication[] }; placements?: Placement[] } };

/** The companies a deployment serves are for those who read the companies: null for the others. */
const shownChoice = <C extends DeploymentChoice | null>(choice: C, { companies }: ApplicationRights): C => (companies || !choice || !('company_ids' in choice) ? choice : { ...choice, company_ids: [] });
const shownDeployments = <D extends Pick<DeploymentChoices, 'in_service' | 'companies'> & { chosen?: DeploymentChoice | null }>(deployments: D, rights: ApplicationRights) => ({
  ...deployments,
  ...('chosen' in deployments ? { chosen: shownChoice(deployments.chosen ?? null, rights) } : {}),
  in_service: deployments.in_service.map((row) => (rights.companies ? row : { ...row, companies: null, shared: false })),
  companies: rights.companies ? deployments.companies : null,
});

const ANSWER_FILTERS = ['open', ...DIFFERENCE_ANSWERS] as const;

/**
 * A page of what the inventories and the records say differently, the applications named as above. `answer`: those a
 * person answered so, or nobody yet (`open`). `counts`: how many of each, whatever the page.
 */
export async function showDifferences(all: readonly Difference[], query: Record<string, unknown>, rights: ApplicationRights) {
  const { page, limit } = pageOf(query);
  const answer = oneOf(query.answer, ANSWER_FILTERS, 'answer');
  const q = boundedText(query.q, 100)?.toLowerCase();
  // Where the servers go is no question: it is read when it is asked for.
  const matching = all.filter((row) => (query.kind ? row.kind === query.kind : row.kind !== PROPOSED_PLACE) && (!query.application || row.application_id === query.application) && (!query.source || row.source === query.source)
    && (!q || [row.server.name, row.server.asset?.name, row.technology?.name].some((name) => name?.toLowerCase().includes(q))));
  const answered = (wanted: (typeof ANSWER_FILTERS)[number]) => matching.filter((row) => (row.answer ?? 'open') === wanted);
  const kept = answer ? answered(answer) : matching;
  const rows = kept.slice((page - 1) * limit, page * limit);
  const names = await rights.named(rows.flatMap((row) => row.application_id ?? []));
  return {
    items: rows.map(({ application_id, deployments, ...row }) => ({ ...row, ...(deployments ? { deployments: shownDeployments(deployments, rights) } : {}), application: application_id ? shownApplication(names.get(application_id)) : null })),
    total: kept.length, page, limit, counts: Object.fromEntries(ANSWER_FILTERS.map((wanted) => [wanted, new Set(answered(wanted).map(({ key }) => key)).size])) as Record<(typeof ANSWER_FILTERS)[number], number>,
  };
}

/** A preview or a report as its reader may see it: the applications they do not read are not named. */
export async function nameApplications<T extends Named>(report: T, rights: ApplicationRights) {
  const { items, deployments, placements } = report.applications;
  const names = await rights.named([...items, ...(deployments?.items ?? []), ...(placements ?? [])].flatMap(({ application }) => (application.kind === 'application' ? [application.id] : [])));
  const named = <I extends OfApplication>(rows: readonly I[]) => rows.map((item) => {
    const application = item.application.kind === 'application' ? shownApplication(names.get(item.application.id)) : item.application;
    return { ...item, application, ...('withheld' in application && item.deployment_name ? { deployment_name: null } : {}) };
  });
  return {
    ...report,
    applications: {
      ...report.applications, items: named(items),
      ...(deployments ? { deployments: { ...deployments, items: named(deployments.items) } } : {}),
      // Only those the person may write are placed for them.
      ...(placements ? { placements: placements.map(({ groups, application, ...offer }) => ({ ...shownDeployments(offer, rights), application: shownApplication(names.get(application.id)), groups: groups.map((group) => ({ ...group, chosen: shownChoice(group.chosen, rights) })) })) } : {}),
    },
  };
}
