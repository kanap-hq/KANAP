import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ENVIRONMENTS } from '../assets/services/assets-base.service';
import { writeAuditLogs } from '../audit/audit.service';
import { moduleRightRequired } from '../auth/module-right-required';
import { escapeLikePattern } from '../common/ag-grid-filtering';
import { ItOpsSettingsService } from '../it-ops-settings/it-ops-settings.service';
import { TechnologyCatalogService } from '../technologies/catalog/technology-catalog.service';
import { technologyReference, UUID_RE } from '../technologies/technology-rows';
import { cveListEnabled } from '../vulnerabilities/cve-list-feed.service';
import { CveNamesService } from '../vulnerabilities/cve-names.service';
import { cveNameKey } from '../vulnerabilities/cve-record';
import type { ApplicationRights, NamedApplication } from './inventory-applications';
import type { Difference } from './inventory-apply.service';
import { pendingSql } from './inventory-plan';
import { InventoryReadingService, lockInventory, targetColumns, writeSoftware, type Proposal } from './inventory-reading.service';
import {
  boundedText, INVENTORY_LIMITS, INVENTORY_LINK_SOURCE, INVENTORY_REPORT_TABLE, INVENTORY_SOURCES, INVENTORY_STATES, type InventoryOpts, type SoftwareTarget,
} from './inventory.types';
import type { ObservedHost } from './server-recognition';

const LIMIT = 50;
const LIMIT_MAX = 200;
const DECIDE_MAX = 500;
const VERSIONS_SHOWN = 5;
const HISTORY = 50;

/** The software of the machines that count: neither set aside nor missing. */
const SEEN = `SELECT i.software_id, count(DISTINCT i.host_id)::int AS servers, count(*) FILTER (WHERE ${pendingSql('i')})::int AS pending
    FROM inventory_installations i
    JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id AND h.state IN ('ambiguous', 'linked') AND ($2::text IS NULL OR h.source = $2)
   WHERE i.tenant_id = $1 AND i.missing_since IS NULL GROUP BY i.software_id`;
/** A target deleted since is a question again, before any new reading says so. */
const LOST = `((s.target_kind = 'technology' AND s.technology_id IS NULL) OR (s.target_kind = 'application' AND s.application_id IS NULL))`;
const SOFTWARE_STATE = `CASE WHEN s.state = 'set_aside' THEN 'set_aside' WHEN s.state = 'to_decide' OR ${LOST} THEN 'to_decide' WHEN seen.pending > 0 THEN 'ready' ELSE 'applied' END`;
const SERVER_STATE = `CASE WHEN h.state = 'missing' THEN 'missing' WHEN h.state = 'ignored' THEN 'set_aside' WHEN h.state = 'linked' AND a.id IS NOT NULL THEN 'applied'
    WHEN h.state = 'ambiguous' AND (h.proposal->>'action' = 'create' OR (h.proposal->>'action' = 'link' AND a.id IS NOT NULL)) THEN 'ready' ELSE 'to_decide' END`;
/** The machines of the inventories, with the record each has or would take. Netbox's have no `observed`. */
const SERVERS = `asset_external_links h
    LEFT JOIN assets a ON a.tenant_id = h.tenant_id AND a.id = CASE WHEN h.state IN ('linked', 'missing') THEN h.asset_id WHEN h.proposal->>'action' = 'link' THEN (h.proposal->>'asset_id')::uuid END
   WHERE h.tenant_id = $1 AND h.observed IS NOT NULL AND ($2::text IS NULL OR h.source = $2)`;

export type ShownTarget =
  | { kind: 'technology'; id: string; reference: string | null; name: string; editor: string | null }
  | Exclude<SoftwareTarget, { kind: 'technology' | 'application' }>
  | { kind: 'application'; id: string; reference: string | null; name: string }
  | { kind: 'application'; withheld: true };

export type SoftwareDecision = { action: 'link'; target: Record<string, unknown> } | { action: 'accept' } | { action: 'set_aside' };
export type ServerDecision = { action: 'link'; asset_id: string } | { action: 'create'; asset: Record<string, unknown> } | { action: 'accept' } | { action: 'set_aside' };

type SoftwareRow = {
  id: string; publisher: string | null; name: string; package_format: string | null; state: string; reason: string; candidates: SoftwareTarget[]; target: SoftwareTarget | null;
  lost: boolean; decided_at: Date | null; decided_by_name: string | null; servers: number; pending: number;
};
type ServerRow = {
  id: string; source: string; external_id: string; name: string; observed: ObservedHost; proposal: Proposal; candidate_asset_ids: string[]; state: string;
  asset_id: string | null; asset_reference: string | null; asset_name: string | null; software: number; pending: number;
};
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
  ) {}

  // ==================== LISTS ====================

  async summary({ manager: mg, tenantId }: InventoryOpts) {
    const software: Array<{ state: string; count: number }> = await mg.query(
      `WITH seen AS (${SEEN}) SELECT ${SOFTWARE_STATE} AS state, count(*)::int AS count FROM inventory_software s JOIN seen ON seen.software_id = s.id WHERE s.tenant_id = $1 GROUP BY 1`, [tenantId, null],
    );
    const servers: Array<{ state: string; count: number }> = await mg.query(`SELECT ${SERVER_STATE} AS state, count(*)::int AS count FROM ${SERVERS} GROUP BY 1`, [tenantId, null]);
    const sources: Array<{ source: string; servers: number; installations: number; last_read_at: Date | null }> = await mg.query(
      `SELECT h.source, count(*)::int AS servers,
              (SELECT count(*)::int FROM inventory_installations i JOIN asset_external_links o ON o.tenant_id = i.tenant_id AND o.id = i.host_id
                WHERE i.tenant_id = $1 AND i.missing_since IS NULL AND o.source = h.source AND o.state <> 'missing') AS installations,
              (SELECT max(l.created_at) FROM audit_log l WHERE l.tenant_id = $1 AND l.table_name = '${INVENTORY_REPORT_TABLE}' AND l.action = 'read' AND l.after_json->>'source' = h.source) AS last_read_at
         FROM asset_external_links h WHERE h.tenant_id = $1 AND h.observed IS NOT NULL AND h.state <> 'missing' GROUP BY h.source ORDER BY h.source`,
      [tenantId],
    );
    const counts = <T extends string>(rows: Array<{ state: string; count: number }>, states: readonly T[]) =>
      Object.fromEntries(states.map((state) => [state, rows.find((row) => row.state === state)?.count ?? 0])) as Record<T, number>;
    return { sources, software: counts(software, INVENTORY_STATES), servers: counts(servers, [...INVENTORY_STATES, 'missing']) };
  }

  async listSoftware(query: Record<string, unknown>, opts: InventoryOpts, rights: ApplicationRights): Promise<Page<Awaited<ReturnType<InventoryListsService['showSoftware']>>[number]>> {
    const state = oneOf(query.state, INVENTORY_STATES, 'state') ?? 'to_decide';
    const sort = oneOf(query.sort, ['vulnerabilities', 'servers', 'name'], 'sort') ?? 'vulnerabilities';
    const descending = (oneOf(query.direction, ['asc', 'desc'], 'direction') ?? (sort === 'name' ? 'asc' : 'desc')) === 'desc';
    const { page, limit } = pageOf(query);
    const rows = await this.software(opts, { state, source: oneOf(query.source, INVENTORY_SOURCES, 'source'), q: boundedText(query.q, 100) });
    // Set aside software has no product to count for.
    const cves = state === 'set_aside' ? new Map<string, number>() : await this.knownCves(opts, rows);
    const value = (row: SoftwareRow) => (sort === 'vulnerabilities' ? cves.get(row.id) ?? -1 : row.servers);
    const byName = (a: SoftwareRow, b: SoftwareRow) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : 1);
    rows.sort((a, b) => (sort === 'name' ? (descending ? byName(b, a) : byName(a, b)) : (descending ? value(b) - value(a) : value(a) - value(b)) || b.servers - a.servers || byName(a, b)));
    return { items: await this.showSoftware(rows.slice((page - 1) * limit, page * limit), cves, opts, rights), total: rows.length, page, limit };
  }

  async softwareDetail(id: string, query: Record<string, unknown>, opts: InventoryOpts, rights: ApplicationRights) {
    const { manager: mg, tenantId } = opts;
    const [row] = UUID_RE.test(id) ? await this.software(opts, { ids: [id] }) : [];
    if (!row) throw new NotFoundException('Software not found');
    const { page, limit } = pageOf(query);
    const installations: Array<{ host_id: string; name: string; asset_id: string | null; asset_reference: string | null; asset_name: string | null; version: string; first_seen_at: Date; missing_since: Date | null; applied: boolean; total: number }> = await mg.query(
      `SELECT h.id AS host_id, h.external_name AS name, a.id AS asset_id, a.asset_reference, a.name AS asset_name, i.version, i.first_seen_at, i.missing_since,
              (i.link_id IS NOT NULL OR i.assignment_id IS NOT NULL) AND NOT ${pendingSql('i')} AS applied, count(*) OVER ()::int AS total
         FROM inventory_installations i
         JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id
         LEFT JOIN assets a ON a.tenant_id = h.tenant_id AND a.id = h.asset_id
        WHERE i.tenant_id = $1 AND i.software_id = $2 ORDER BY lower(h.external_name), h.id, i.version LIMIT $3 OFFSET $4`,
      [tenantId, id, limit, (page - 1) * limit],
    );
    const [shown] = await this.showSoftware([row], await this.knownCves(opts, [row]), opts, rights);
    return {
      ...shown,
      installations: {
        items: installations.map((item) => ({
          server: { id: item.host_id, name: item.name, asset: item.asset_id ? { id: item.asset_id, reference: item.asset_reference, name: item.asset_name } : null },
          version: item.version || null, first_seen_at: item.first_seen_at, missing_since: item.missing_since, applied: item.applied,
        })),
        total: installations[0]?.total ?? 0, page, limit,
      },
      history: await this.history('inventory_software', id, opts, rights),
    };
  }

  async listServers(query: Record<string, unknown>, opts: InventoryOpts) {
    const state = oneOf(query.state, [...INVENTORY_STATES, 'missing'] as const, 'state') ?? 'to_decide';
    const sort = oneOf(query.sort, ['name', 'software'], 'sort') ?? 'name';
    const direction = (oneOf(query.direction, ['asc', 'desc'], 'direction') ?? (sort === 'name' ? 'asc' : 'desc')).toUpperCase();
    const { page, limit } = pageOf(query);
    const q = boundedText(query.q, 100);
    const rows: Array<ServerRow & { total: number }> = await opts.manager.query(
      `${this.serversSql()} AND ($3::text IS NULL OR ${SERVER_STATE} = $3) AND ($4::text IS NULL OR h.external_name ILIKE $4 OR h.observed->>'fqdn' ILIKE $4)
        ORDER BY ${sort === 'software' ? `software ${direction}, ` : ''}lower(h.external_name) ${sort === 'name' ? direction : 'ASC'}, h.id LIMIT $5 OFFSET $6`,
      [opts.tenantId, oneOf(query.source, INVENTORY_SOURCES, 'source'), state, q ? `%${escapeLikePattern(q)}%` : null, limit, (page - 1) * limit],
    );
    return { items: await this.showServers(rows, opts), total: rows[0]?.total ?? 0, page, limit };
  }

  async serverDetail(id: string, opts: InventoryOpts, rights: ApplicationRights) {
    const [row] = UUID_RE.test(id) ? await this.servers(opts, [id]) : [];
    if (!row) throw new NotFoundException('Server not found');
    return { ...(await this.showServers([row], opts))[0], history: await this.history('inventory_servers', id, opts, rights) };
  }

  // ==================== DECISIONS ====================

  async decideSoftware(body: { ids?: unknown; decision?: unknown }, opts: InventoryOpts, rights: ApplicationRights) {
    const ids = idsOf(body?.ids);
    const decision = (body?.decision ?? {}) as SoftwareDecision;
    if (!['link', 'accept', 'set_aside'].includes(decision.action)) throw new BadRequestException("decision.action must be 'link', 'accept' or 'set_aside'.");
    const { manager: mg, tenantId, userId = null } = opts;
    const target = decision.action === 'link' ? await this.targetOf(decision.target, opts, rights) : null;
    await lockInventory(mg, tenantId);
    const rows = await this.software(opts, { ids });
    const skipped = ids.filter((id) => !rows.some((row) => row.id === id)).map((id) => ({ id, reason: 'not_found' }));
    const first = rows.flatMap((row) => (row.candidates[0]?.kind === 'application' ? [row.candidates[0].id] : []));
    const readable = rights.write ? await rights.named(first) : new Map<string, NamedApplication>();
    const changes: Array<Parameters<typeof writeSoftware>[2][number]> = [];
    for (const row of rows) {
      const next = decision.action === 'accept' ? row.candidates[0] ?? null : target;
      if (decision.action === 'accept' && !next) skipped.push({ id: row.id, reason: 'no_candidate' });
      else if (decision.action === 'accept' && next!.kind === 'application' && !readable.has(next!.id)) skipped.push({ id: row.id, reason: 'withheld' });
      else changes.push({ id: row.id, state: next ? 'ready' : 'set_aside', reason: 'person', ...targetColumns(next) });
    }
    if (changes.length > 0) {
      await writeSoftware(mg, tenantId, changes, { userId });
      await this.detachSoftware(mg, tenantId, changes.map(({ id }) => id));
    }
    return this.softwareChanged(rows, changes.map(({ id }) => id), skipped, opts, rights);
  }

  async undoSoftware(body: { ids?: unknown }, opts: InventoryOpts, rights: ApplicationRights) {
    const ids = idsOf(body?.ids);
    const { manager: mg, tenantId } = opts;
    await lockInventory(mg, tenantId);
    const rows = await this.software(opts, { ids });
    const decided = rows.filter((row) => row.decided_at).map(({ id }) => id);
    const skipped = ids.filter((id) => !decided.includes(id)).map((id) => ({ id, reason: rows.some((row) => row.id === id) ? 'not_decided' : 'not_found' }));
    if (decided.length > 0) {
      await writeSoftware(mg, tenantId, decided.map((id) => ({ id, state: 'to_decide', reason: 'unknown', ...targetColumns(null) })), null);
      await this.reading.recognizeAgain(mg, tenantId, decided);
      await this.detachSoftware(mg, tenantId, decided);
    }
    return this.softwareChanged(rows, decided, skipped, opts, rights);
  }

  async decideServers(body: { ids?: unknown; decision?: unknown }, opts: InventoryOpts) {
    const ids = idsOf(body?.ids);
    const decision = (body?.decision ?? {}) as ServerDecision;
    if (!['link', 'create', 'accept', 'set_aside'].includes(decision.action)) throw new BadRequestException("decision.action must be 'link', 'create', 'accept' or 'set_aside'.");
    if (decision.action === 'link' && ids.length !== 1) throw new BadRequestException('A record is chosen for one server at a time.');
    const { manager: mg, tenantId } = opts;
    const asset = decision.action === 'create' ? await this.newAssetOf(decision.asset, opts) : null;
    if (decision.action === 'link' && !UUID_RE.test(String(decision.asset_id))) throw new BadRequestException('asset_id is required.');
    await lockInventory(mg, tenantId);
    const rows = await this.servers(opts, ids);
    const skipped = ids.filter((id) => !rows.some((row) => row.id === id)).map((id) => ({ id, reason: 'not_found' }));
    const at = new Date().toISOString();
    const taken = new Set<string>();
    const changes: Array<{ row: ServerRow; proposal: Proposal }> = [];
    for (const row of rows) {
      const by = { by: 'person' as const, reason: 'person', at };
      if (decision.action === 'set_aside') changes.push({ row, proposal: { ...by, action: 'set_aside' } });
      else if (decision.action === 'create') changes.push({ row, proposal: { ...by, action: 'create', asset: asset! } });
      else {
        const assetId = decision.action === 'link' ? decision.asset_id : row.candidate_asset_ids[0];
        const refusal = !assetId ? 'no_candidate' : taken.has(assetId) ? 'record_taken' : await this.recordRefusal(assetId, row, opts);
        if (refusal && decision.action === 'link') {
          if (refusal === 'asset_not_found') throw new NotFoundException('Asset not found');
          throw new ConflictException({ statusCode: 409, code: refusal, message: refusal === 'record_taken' ? 'Another server of this inventory already has this record.' : 'A cluster is several servers: choose one of them.' });
        }
        if (refusal) { skipped.push({ id: row.id, reason: refusal }); continue; }
        taken.add(assetId);
        changes.push({ row, proposal: { ...by, action: 'link', asset_id: assetId } });
      }
    }
    return this.serversChanged(changes, skipped, opts);
  }

  async undoServers(body: { ids?: unknown }, opts: InventoryOpts) {
    const ids = idsOf(body?.ids);
    const { manager: mg, tenantId } = opts;
    await lockInventory(mg, tenantId);
    const rows = await this.servers(opts, ids);
    const decided = rows.filter((row) => row.proposal.by === 'person' || row.state === 'applied' || row.state === 'missing');
    const skipped = ids.filter((id) => !decided.some((row) => row.id === id)).map((id) => ({ id, reason: rows.some((row) => row.id === id) ? 'not_decided' : 'not_found' }));
    // The rules find the record it has: there is nothing to take back.
    const changes = (await this.reading.proposeAgain(mg, tenantId, decided)).filter(({ row, proposal }) => {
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

  // ==================== INSIDE ====================

  private software({ manager: mg, tenantId }: InventoryOpts, filter: { state?: string; source?: string | null; q?: string | null; ids?: readonly string[] }): Promise<SoftwareRow[]> {
    return mg.query(
      `WITH seen AS (${SEEN})
       SELECT s.id, s.publisher, s.name, s.package_format, ${SOFTWARE_STATE} AS state, CASE WHEN ${LOST} THEN 'target_deleted' ELSE s.reason END AS reason, s.candidates,
              CASE WHEN ${LOST} THEN NULL ELSE s.target END AS target, ${LOST} IS TRUE AS lost, s.decided_at, ${PERSON} AS decided_by_name,
              COALESCE(seen.servers, 0) AS servers, COALESCE(seen.pending, 0) AS pending
         FROM inventory_software s ${filter.ids ? 'LEFT JOIN' : 'JOIN'} seen ON seen.software_id = s.id
         LEFT JOIN users u ON u.tenant_id = s.tenant_id AND u.id = s.decided_by
        WHERE s.tenant_id = $1 AND ($3::text IS NULL OR ${SOFTWARE_STATE} = $3) AND ($4::text IS NULL OR s.name ILIKE $4 OR s.publisher ILIKE $4)
          AND ($5::uuid[] IS NULL OR s.id = ANY($5::uuid[]))`,
      [tenantId, filter.source ?? null, filter.state ?? null, filter.q ? `%${escapeLikePattern(filter.q)}%` : null, filter.ids ?? null],
    );
  }

  private serversSql(): string {
    return `SELECT h.id, h.source, h.external_id, h.external_name AS name, h.observed, h.proposal, h.candidate_asset_ids, ${SERVER_STATE} AS state,
                   a.id AS asset_id, a.asset_reference, a.name AS asset_name, count(*) OVER ()::int AS total,
                   (SELECT count(*)::int FROM inventory_installations i WHERE i.tenant_id = h.tenant_id AND i.host_id = h.id AND i.missing_since IS NULL) AS software,
                   (SELECT count(*)::int FROM inventory_installations i JOIN inventory_software s ON s.tenant_id = i.tenant_id AND s.id = i.software_id AND s.state <> 'set_aside'
                     WHERE i.tenant_id = h.tenant_id AND i.host_id = h.id AND ${pendingSql('i')}) AS pending
              FROM ${SERVERS}`;
  }

  private servers({ manager: mg, tenantId }: InventoryOpts, ids: readonly string[]): Promise<ServerRow[]> {
    return mg.query(`${this.serversSql()} AND h.id = ANY($3::uuid[]) ORDER BY h.id`, [tenantId, null, ids]);
  }

  private async showSoftware(rows: readonly SoftwareRow[], cves: ReadonlyMap<string, number>, { manager: mg, tenantId }: InventoryOpts, rights: ApplicationRights) {
    const show = await this.presenter(rows.flatMap((row) => [...row.candidates, ...(row.target ? [row.target] : [])]), mg, tenantId, rights);
    const versions: Array<{ software_id: string; sources: string[]; versions: Array<{ version: string | null; servers: number }>; total: number }> = rows.length === 0 ? [] : await mg.query(
      `SELECT v.software_id, (array_agg(v.item ORDER BY v.rank))[1:${VERSIONS_SHOWN}] AS versions, count(*)::int AS total,
              (SELECT array_agg(DISTINCT h.source ORDER BY h.source) FROM inventory_installations i JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id
                WHERE i.tenant_id = $1 AND i.software_id = v.software_id AND i.missing_since IS NULL) AS sources
         FROM (SELECT i.software_id, jsonb_build_object('version', NULLIF(i.version, ''), 'servers', count(DISTINCT i.host_id)) AS item,
                      row_number() OVER (PARTITION BY i.software_id ORDER BY count(DISTINCT i.host_id) DESC, i.version DESC) AS rank
                 FROM inventory_installations i JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id AND h.state IN ('ambiguous', 'linked')
                WHERE i.tenant_id = $1 AND i.missing_since IS NULL AND i.software_id = ANY($2::uuid[]) GROUP BY i.software_id, i.version) v
        GROUP BY v.software_id`,
      [tenantId, rows.map(({ id }) => id)],
    );
    const seen = new Map(versions.map((row) => [row.software_id, row]));
    return rows.map((row) => {
      const candidates = row.candidates.map(show);
      const shown = candidates.filter((target) => !('withheld' in target));
      return {
        id: row.id, publisher: row.publisher, name: row.name, sources: seen.get(row.id)?.sources ?? [], state: row.state, reason: row.reason,
        decided_by: row.decided_at ? 'person' : 'rule', decided_at: row.decided_at, decided_by_name: row.decided_by_name, target: row.target ? show(row.target) : null,
        candidates: shown, candidates_withheld: candidates.length - shown.length, servers: row.servers, versions: seen.get(row.id)?.versions ?? [], versions_total: seen.get(row.id)?.total ?? 0,
        pending: row.pending, known_cves: cves.get(row.id) ?? null,
      };
    });
  }

  private async showServers(rows: readonly ServerRow[], { manager: mg, tenantId }: InventoryOpts) {
    const byId = await this.assetsById(rows.flatMap((row) => row.candidate_asset_ids), mg, tenantId);
    return rows.map((row) => ({
      id: row.id, source: row.source, external_id: row.external_id, name: row.name, fqdn: row.observed.fqdn, serial: row.observed.serial, kind: row.observed.kind, os: row.observed.os,
      // The record it had, or was to take, was deleted since the last reading.
      state: row.state, reason: row.state === 'to_decide' && row.proposal.action ? 'asset_deleted' : row.proposal.reason,
      decided_by: row.proposal.by, asset: row.asset_id ? { id: row.asset_id, reference: row.asset_reference, name: row.asset_name } : null,
      proposal: row.state === 'ready' ? { action: row.proposal.action, ...(row.proposal.asset ? { asset: row.proposal.asset } : {}) } : null,
      candidates: row.candidate_asset_ids.flatMap((id) => byId.get(id) ?? []), software: row.software, pending: row.pending, missing_since: row.proposal.missing_since ?? null,
    }));
  }

  /** The names of technologies and applications, read once: an application the person does not read has none. */
  private async assetsById(ids: readonly string[], mg: EntityManager, tenantId: string) {
    const rows: Array<{ id: string; reference: string | null; name: string }> = await mg.query(
      `SELECT id, asset_reference AS reference, name FROM assets WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, ids],
    );
    return new Map(rows.map((row) => [row.id, row]));
  }

  private async presenter(targets: readonly SoftwareTarget[], mg: EntityManager, tenantId: string, rights: ApplicationRights): Promise<(target: SoftwareTarget) => ShownTarget> {
    const technologies: Array<{ id: string; item_number: number; name: string; editor: string | null }> = await mg.query(
      `SELECT id, item_number, name, editor FROM technologies WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, targets.flatMap((target) => (target.kind === 'technology' ? [target.id] : []))],
    );
    const byId = new Map(technologies.map((row) => [row.id, row]));
    const applications = await rights.named(targets.flatMap((target) => (target.kind === 'application' ? [target.id] : [])));
    return (target) => {
      if (target.kind === 'technology') {
        const row = byId.get(target.id);
        return { kind: 'technology', id: target.id, reference: row ? technologyReference(row.item_number) : null, name: row?.name ?? '', editor: row?.editor ?? null };
      }
      return target.kind === 'application' ? shownApplication(applications.get(target.id)) : target;
    };
  }

  /** The CVE published on each product, whatever the version, by the names it carries on CVE.org. */
  private async knownCves({ manager: mg, tenantId }: InventoryOpts, rows: readonly SoftwareRow[]): Promise<Map<string, number>> {
    if (!cveListEnabled()) return new Map();
    const lead = rows.flatMap((row) => { const target = row.target ?? row.candidates.find(({ kind }) => kind !== 'application'); return target ? [{ id: row.id, target }] : []; });
    const technologies: Array<{ id: string; cve_names: unknown }> = await mg.query(
      `SELECT id, cve_names FROM technologies WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, lead.flatMap(({ target }) => (target.kind === 'technology' ? [target.id] : []))],
    );
    const held = new Map(technologies.map((row) => [row.id, row.cve_names]));
    const products = await this.catalog.effectiveProducts(mg, lead.flatMap(({ target }) => (target.kind === 'catalog' ? [target.key] : [])));
    const names = lead.flatMap(({ id, target }) => {
      const list = target.kind === 'technology' ? held.get(target.id) : target.kind === 'catalog' ? products.get(target.key)?.cve_names : target.kind === 'cve_name' ? [target] : [];
      return (Array.isArray(list) ? list : []).map((name: { vendor?: unknown; product?: unknown }) => ({ id, vendor: cveNameKey(String(name.vendor ?? '')), product: cveNameKey(String(name.product ?? '')) }));
    });
    if (names.length === 0) return new Map();
    const counts: Array<{ id: string; cves: number }> = await mg.query(
      `SELECT n.id, count(DISTINCT a.cve_id)::int AS cves FROM unnest($1::text[], $2::text[], $3::text[]) AS n(id, vendor, product)
         JOIN vulnerability_cve_affected a ON a.vendor_key = n.vendor AND a.product_key = n.product
         JOIN vulnerability_cve_records r ON r.cve_id = a.cve_id AND r.state = 'published' GROUP BY n.id`,
      [names.map((name) => name.id), names.map((name) => name.vendor), names.map((name) => name.product)],
    );
    const found = new Map(counts.map((row) => [row.id, row.cves]));
    return new Map(names.map(({ id }) => [id, found.get(id) ?? 0]));
  }

  /** What a person chose, checked: a product that exists, an application they may write. */
  private async targetOf(value: unknown, opts: InventoryOpts, rights: ApplicationRights): Promise<SoftwareTarget> {
    const { manager: mg, tenantId } = opts;
    const given = (value ?? {}) as Record<string, unknown>;
    const technologyNamed = async (where: string, wanted: string): Promise<SoftwareTarget | null> => {
      const [row]: Array<{ id: string }> = await mg.query(`SELECT id FROM technologies WHERE tenant_id = $1 AND ${where}`, [tenantId, wanted]);
      return row ? { kind: 'technology', id: row.id } : null;
    };
    if (given.kind === 'technology') {
      const found = UUID_RE.test(String(given.id)) ? await technologyNamed('id = $2::uuid', String(given.id)) : null;
      if (!found) throw new NotFoundException('Technology not found');
      return found;
    }
    if (given.kind === 'catalog') {
      const key = String(given.key ?? '');
      const product = (await this.catalog.effectiveProducts(mg, [key])).get(key);
      if (!product) throw new NotFoundException('Catalog entry not found');
      return await technologyNamed('catalog_key = $2', key) ?? { kind: 'catalog', key, name: product.name, editor: product.editor };
    }
    if (given.kind === 'cve_name') {
      const offer = await this.cveNames.offer(mg, tenantId, { vendor: given.vendor, product: given.product });
      if (!offer) throw new NotFoundException('No CVE is published under this name');
      return offer.technology ? { kind: 'technology', id: offer.technology.id } : { kind: 'cve_name', vendor: offer.vendor, product: offer.product, name: offer.name, editor: offer.editor };
    }
    if (given.kind === 'new') {
      const name = boundedText(given.name, INVENTORY_LIMITS.publisher);
      if (!name) throw new BadRequestException('A name is required.');
      return await technologyNamed('lower(name) = lower($2)', name) ?? { kind: 'new', name, editor: boundedText(given.editor, INVENTORY_LIMITS.publisher) };
    }
    if (given.kind === 'application') {
      const id = String(given.id ?? '');
      if (!UUID_RE.test(id) || !(await rights.named([id])).has(id)) throw new NotFoundException('Application not found');
      if (!rights.write) throw moduleRightRequired('applications', 'member', 'You cannot change the servers of an application.');
      return { kind: 'application', id };
    }
    throw new BadRequestException("target.kind must be 'technology', 'catalog', 'cve_name', 'new' or 'application'.");
  }

  /** What a server record needs and no inventory says. */
  private async newAssetOf(value: unknown, { manager: mg, tenantId }: InventoryOpts): Promise<NonNullable<Proposal['asset']>> {
    const given = (value ?? {}) as Record<string, unknown>;
    const kind = String(given.kind ?? '');
    const environment = String(given.environment ?? '');
    const location_id = String(given.location_id ?? '');
    const { serverKinds } = await this.itOps.getSettings(tenantId, { manager: mg });
    if (!serverKinds.some(({ code }) => code === kind)) throw new BadRequestException('asset.kind is not a type of asset of this workspace.');
    if (!(ENVIRONMENTS as readonly string[]).includes(environment)) throw new BadRequestException('asset.environment is not an environment.');
    const [location] = UUID_RE.test(location_id) ? await mg.query(`SELECT id FROM locations WHERE tenant_id = $1 AND id = $2`, [tenantId, location_id]) : [];
    if (!location) throw new BadRequestException('asset.location_id is not a location of this workspace.');
    return { kind, environment, location_id };
  }

  private async recordRefusal(assetId: string, row: ServerRow, { manager: mg, tenantId }: InventoryOpts): Promise<string | null> {
    const [asset]: Array<{ is_cluster: boolean; taken: boolean }> = await mg.query(
      `SELECT a.is_cluster, EXISTS (SELECT 1 FROM asset_external_links h WHERE h.tenant_id = $1 AND h.source = $3 AND h.observed IS NOT NULL AND h.id <> $4
                AND ((h.state IN ('linked', 'missing') AND h.asset_id = a.id) OR (h.state = 'ambiguous' AND h.proposal->>'by' = 'person' AND h.proposal->>'asset_id' = a.id::text))) AS taken
         FROM assets a WHERE a.tenant_id = $1 AND a.id = $2`,
      [tenantId, assetId, row.source, row.id],
    );
    return !asset ? 'asset_not_found' : asset.is_cluster ? 'asset_is_cluster' : asset.taken ? 'record_taken' : null;
  }

  /** Lets go of what was written for the software when it now becomes something else. The links stay, and are signalled. */
  private async detachSoftware(mg: EntityManager, tenantId: string, ids: readonly string[]): Promise<void> {
    await mg.query(
      `UPDATE inventory_installations i SET link_id = NULL, assignment_id = NULL, applied_version = NULL
         FROM inventory_software s
        WHERE i.tenant_id = $1 AND i.software_id = ANY($2::uuid[]) AND s.tenant_id = i.tenant_id AND s.id = i.software_id
          AND (i.link_id IS NOT NULL OR i.assignment_id IS NOT NULL OR i.applied_version IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM asset_technologies at WHERE at.tenant_id = i.tenant_id AND at.id = i.link_id AND at.technology_id = s.technology_id)
          AND NOT EXISTS (SELECT 1 FROM app_asset_assignments aa JOIN app_instances ai ON ai.tenant_id = aa.tenant_id AND ai.id = aa.app_instance_id
                           WHERE aa.tenant_id = i.tenant_id AND aa.id = i.assignment_id AND ai.application_id = s.application_id)`,
      [tenantId, ids],
    );
  }

  private async softwareChanged(before: readonly SoftwareRow[], ids: readonly string[], skipped: Array<{ id: string; reason: string }>, opts: InventoryOpts, rights: ApplicationRights) {
    const rows = ids.length > 0 ? await this.software(opts, { ids }) : [];
    // As the audit log page reads it: the record by its id, a product nobody has a record of yet by its name.
    const said = ({ name, publisher, state, target }: SoftwareRow) => ({
      name, publisher, state: state === 'applied' ? 'ready' : state,
      technology_id: target?.kind === 'technology' ? target.id : null, application_id: target?.kind === 'application' ? target.id : null, product: target && 'name' in target ? target.name : null,
    });
    const old = new Map(before.map((row) => [row.id, row]));
    await writeAuditLogs(opts.manager, rows.map((row) => ({
      table: 'inventory_software', recordId: row.id, action: 'update', before: said(old.get(row.id)!), after: said(row), userId: opts.userId ?? null, ...opts.audit,
    })));
    return { updated: rows.length, skipped, items: await this.showSoftware(rows, await this.knownCves(opts, rows), opts, rights) };
  }

  /** Writes what becomes of the machines; one already applied leaves its record, whose links stay and are signalled. */
  private async serversChanged(changes: ReadonlyArray<{ row: ServerRow; proposal: Proposal; candidates?: string[] }>, skipped: Array<{ id: string; reason: string }>, opts: InventoryOpts) {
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
      await mg.query(
        `UPDATE asset_external_links h SET state = CASE WHEN w.proposal->>'action' = 'set_aside' THEN 'ignored' ELSE 'ambiguous' END, asset_id = NULL, proposal = w.proposal,
                candidate_asset_ids = CASE WHEN w.candidates IS NULL THEN h.candidate_asset_ids ELSE ARRAY(SELECT jsonb_array_elements_text(w.candidates)::uuid) END, updated_at = now()
           FROM jsonb_to_recordset($2::jsonb) AS w(id uuid, proposal jsonb, candidates jsonb) WHERE h.tenant_id = $1 AND h.id = w.id`,
        [tenantId, JSON.stringify(moved.map(({ row, proposal, candidates }) => ({ id: row.id, proposal, candidates })))],
      );
      await mg.query(
        `UPDATE inventory_installations SET link_id = NULL, assignment_id = NULL, applied_version = NULL WHERE tenant_id = $1 AND host_id = ANY($2::uuid[])
            AND (link_id IS NOT NULL OR assignment_id IS NOT NULL OR applied_version IS NOT NULL)`,
        [tenantId, ids],
      );
    }
    const rows = await this.servers(opts, changes.map(({ row }) => row.id));
    const old = new Map(changes.map(({ row }) => [row.id, row]));
    const said = ({ name, state, asset_id, proposal: { asset } }: ServerRow) => ({
      name, state: state === 'applied' ? 'ready' : state, asset_id, kind: asset?.kind ?? null, environment: asset?.environment ?? null, location_id: asset?.location_id ?? null,
    });
    await writeAuditLogs(mg, rows.map((row) => ({
      table: 'inventory_servers', recordId: row.id, action: 'update', before: said(old.get(row.id)!), after: said(row), userId: opts.userId ?? null, ...opts.audit,
    })));
    return { updated: rows.length, skipped, items: await this.showServers(rows, opts), left_links: left };
  }

  private async history(table: string, id: string, { manager: mg, tenantId }: InventoryOpts, rights: ApplicationRights) {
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
    const said = (value: Record<string, any> | null) => {
      if (!value) return null;
      if (table === 'inventory_servers') {
        return { state: value.state, asset: value.asset_id ? assets.get(value.asset_id) ?? null : null, kind: value.kind, environment: value.environment, location_id: value.location_id };
      }
      const [target] = targets(value);
      return { state: value.state, target: target ? show(target) : value.product ? { kind: 'product' as const, name: value.product as string } : null };
    };
    return rows.map((row) => ({ at: row.at, by: row.by, before: said(row.before), after: said(row.after) }));
  }
}

/** A person's name, as the lists show it. */
const PERSON = `NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '')`;

export const shownApplication = (row: NamedApplication | undefined): ShownTarget => (row ? { kind: 'application', ...row } : { kind: 'application', withheld: true });

const countsOf = ({ servers, technologies, versions, links, operating_systems, applications, waiting, differences }: Record<string, any>) => ({
  servers_created: servers?.created ?? 0, servers_linked: servers?.linked ?? 0, technologies: technologies?.created ?? 0, versions: versions?.created ?? 0,
  links_created: links?.created ?? 0, links_updated: links?.updated ?? 0, operating_systems: operating_systems?.written ?? 0, applications: applications?.assigned ?? 0,
  waiting: waiting?.installations ?? 0, differences: differences ?? 0,
});

type Named = { applications: { assigned: number; items: Array<{ application: { kind: 'application'; id: string }; server: { id: string; name: string } }> } };

/** A page of what the inventories and the records say differently, the applications named as above. */
export async function showDifferences(all: readonly Difference[], query: Record<string, unknown>, rights: ApplicationRights) {
  const { page, limit } = pageOf(query);
  const kept = all.filter((row) => (!query.kind || row.kind === query.kind) && (!query.source || row.source === query.source));
  const rows = kept.slice((page - 1) * limit, page * limit);
  const names = await rights.named(rows.flatMap((row) => row.application_id ?? []));
  return {
    items: rows.map(({ application_id, ...row }) => ({ ...row, application: application_id ? shownApplication(names.get(application_id)) : null })),
    total: kept.length, page, limit,
  };
}

/** A preview or a report as its reader may see it: the applications they do not read are not named. */
export async function nameApplications<T extends Named>(report: T, rights: ApplicationRights) {
  const names = await rights.named(report.applications.items.map(({ application }) => application.id));
  return { ...report, applications: { ...report.applications, items: report.applications.items.map((item) => ({ ...item, application: shownApplication(names.get(item.application.id)) })) } };
}
