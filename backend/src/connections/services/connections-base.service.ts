import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { Connection } from '../connection.entity';
import { ConnectionServer } from '../connection-server.entity';
import { ConnectionProtocol } from '../connection-protocol.entity';
import { ConnectionLeg } from '../connection-leg.entity';
import { Asset } from '../../assets/asset.entity';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { resolveOfferedCatalogCode, resolveOfferedCatalogCodes } from '../../it-ops-settings/catalog-resolve';
import { classificationRankSql, resolveClassificationOption, type ClassificationCatalog } from '../../it-ops-settings/classification-catalog';
import { linkUsagesOf, readCrossReadAccess, type StoredConnectionLink } from '../../interface-connection-links/connection-link-usages';
import { moduleRightRequired } from '../../auth/module-right-required';
import { hasLevel } from '../../common/relations/relations-access';
import type { InterfaceUsageReader } from '../../interfaces/services/interfaces-base.service';

/**
 * Topology types for connections.
 */
export type Topology = 'server_to_server' | 'multi_server';

/**
 * Connection criticality levels.
 */
/**
 * Environment values for connections.
 */
export const ENVIRONMENTS = ['prod', 'pre_prod', 'qa', 'test', 'dev', 'sandbox'] as const;
export type EnvironmentValue = (typeof ENVIRONMENTS)[number];

/**
 * Hop input type for connection path hops (network intermediaries).
 */
export type LegInput = {
  order_index: number;
  function_code: string | null;
  equipment_asset_id: string | null;
  equipment_entity_code: string | null;
  protocol_codes: string[];
  port_override: string | null;
  notes: string | null;
};

/**
 * Per connection with physical links (one binding per link): the highest criticality and data class
 * among the interfaces of those usages by the tenant catalog's rank, each axis on its own, whether
 * any of them carries PII, and whether some value is missing from the catalog. The ranking follows
 * highestClassification: values outside the catalog do not rank and mark the result incomplete.
 * Interfaces, interface instances, usages and links are counted distinct, so several links never
 * multiply a count.
 * The links come with the values of their interfaces (`linkedInterfaceRiskParams`).
 */
const LINKED_INTERFACE_RISK_SQL = `
  SELECT u.connection_id,
         CAST(COUNT(DISTINCT u.interface_id) AS int) AS interface_count,
         CAST(COUNT(DISTINCT u.interface_instance_id) AS int) AS interface_instance_count,
         CAST(COUNT(DISTINCT u.interface_binding_id) AS int) AS usage_count,
         CAST(COUNT(DISTINCT u.link_id) AS int) AS link_count,
         (ARRAY_AGG(cr.code ORDER BY cr.rank DESC) FILTER (WHERE cr.code IS NOT NULL))[1] AS criticality,
         (ARRAY_AGG(dc.code ORDER BY dc.rank DESC) FILTER (WHERE dc.code IS NOT NULL))[1] AS data_class,
         BOOL_OR(u.contains_pii) AS contains_pii,
         BOOL_OR(cr.code IS NULL OR dc.code IS NULL) FILTER (WHERE u.interface_id IS NOT NULL) AS incomplete
  FROM unnest(CAST(:erLinks AS uuid[]), CAST(:erConnections AS uuid[]), CAST(:erUsages AS uuid[]), CAST(:erInstances AS uuid[]),
              CAST(:erInterfaces AS uuid[]), CAST(:erCriticalities AS text[]), CAST(:erDataClasses AS text[]), CAST(:erPii AS boolean[]))
       AS u(link_id, connection_id, interface_binding_id, interface_instance_id, interface_id, criticality, data_class, contains_pii)
  LEFT JOIN UNNEST(CAST(:erCritCodes AS text[]), CAST(:erCritRanks AS float8[])) AS cr(code, rank) ON cr.code = u.criticality
  LEFT JOIN UNNEST(CAST(:erClassCodes AS text[]), CAST(:erClassRanks AS float8[])) AS dc(code, rank) ON dc.code = u.data_class
  GROUP BY u.connection_id
`.trim();

/**
 * The links of the tenant (of the connections `ids` when given) with their usage and its interface, one array per column.
 * One table at a time by ids: joined, a planner with stale statistics reads the interfaces of the workspace for each link.
 */
async function linkedInterfaceRiskParams(mg: EntityManager, tenantId: string, ids?: string[]): Promise<Record<string, unknown[]>> {
  const links: StoredConnectionLink[] = await mg.query(`SELECT x.id, x.connection_id, x.interface_binding_id FROM interface_connection_links x
    WHERE x.tenant_id = $1 AND ($2::uuid[] IS NULL OR x.connection_id = ANY($2::uuid[]))`, [tenantId, ids ?? null]);
  const bindings: Array<{ id: string; interface_id: string; interface_instance_id: string }> = await mg.query(
    'SELECT b.id, b.interface_id, b.interface_instance_id FROM interface_bindings b WHERE b.tenant_id = $1 AND b.id = ANY($2::uuid[])',
    [tenantId, [...new Set(links.map((link) => link.interface_binding_id))]]);
  const interfaces = new Map<string, { id: string; criticality: string | null; data_class: string | null; contains_pii: boolean }>((await mg.query(
    'SELECT i.id, i.criticality, i.data_class, i.contains_pii FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])',
    [tenantId, [...new Set(bindings.map((binding) => binding.interface_id))]])).map((row: { id: string }) => [row.id, row]));
  const rows = linkUsagesOf(links, bindings).map(({ link, binding }) => ({ link, binding, intf: interfaces.get(binding.interface_id) }));
  return {
    erLinks: rows.map(({ link }) => link.id), erConnections: rows.map(({ link }) => link.connection_id),
    erUsages: rows.map(({ binding }) => binding.id), erInstances: rows.map(({ binding }) => binding.interface_instance_id),
    erInterfaces: rows.map(({ intf }) => intf?.id ?? null), erCriticalities: rows.map(({ intf }) => intf?.criticality ?? null),
    erDataClasses: rows.map(({ intf }) => intf?.data_class ?? null), erPii: rows.map(({ intf }) => intf?.contains_pii ?? null),
  };
}

/**
 * Effective risk of a connection aliased `c` joined to `er` (joinEffectiveRisk). A derived
 * connection takes the values of its linked interfaces; with none linked (no link, or links on
 * configurations without usage), criticality and data class are unknown (null) and PII keeps the
 * stored flag. A manual connection keeps its values. The counts hold in both modes.
 * The list filters, sorts and pages on these, so the rows show what was filtered.
 */
export const EFFECTIVE_RISK = {
  criticality: `(CASE WHEN c.risk_mode = 'derived' THEN er.criticality ELSE c.criticality END)`,
  data_class: `(CASE WHEN c.risk_mode = 'derived' THEN er.data_class ELSE c.data_class END)`,
  contains_pii: `(CASE WHEN c.risk_mode = 'derived' AND er.interface_count > 0 THEN er.contains_pii ELSE c.contains_pii END)`,
  incomplete: `(CASE WHEN c.risk_mode = 'derived' THEN COALESCE(er.incomplete, true) ELSE false END)`,
  interface_count: `COALESCE(er.interface_count, 0)`,
  interface_instance_count: `COALESCE(er.interface_instance_count, 0)`,
  usage_count: `COALESCE(er.usage_count, 0)`,
  link_count: `COALESCE(er.link_count, 0)`,
} as const;

/** Catalog rank of an effective classification, for sorting by severity (null when not in the catalog). */
export const EFFECTIVE_RISK_RANK = {
  criticality: classificationRankSql(EFFECTIVE_RISK.criticality, 'erCritCodes', 'erCritRanks'),
  data_class: classificationRankSql(EFFECTIVE_RISK.data_class, 'erClassCodes', 'erClassRanks'),
} as const;

export type EffectiveRisk = {
  effective_criticality: string | null;
  effective_data_class: string | null;
  effective_contains_pii: boolean;
  derived_interface_count: number;
  classification_incomplete: boolean;
};

/** Adds the effective risk columns to a query built with joinEffectiveRisk. */
export function selectEffectiveRisk(qb: SelectQueryBuilder<Connection>): void {
  qb.addSelect(EFFECTIVE_RISK.criticality, 'effective_criticality')
    .addSelect(EFFECTIVE_RISK.data_class, 'effective_data_class')
    .addSelect(EFFECTIVE_RISK.contains_pii, 'effective_contains_pii')
    .addSelect(EFFECTIVE_RISK.interface_count, 'derived_interface_count')
    .addSelect(EFFECTIVE_RISK.incomplete, 'classification_incomplete');
}

/** Reads the columns added by selectEffectiveRisk from a raw row. */
export function readEffectiveRisk(row: Record<string, any>): EffectiveRisk {
  return {
    effective_criticality: row.effective_criticality ?? null,
    effective_data_class: row.effective_data_class ?? null,
    effective_contains_pii: row.effective_contains_pii === true,
    derived_interface_count: Number(row.derived_interface_count) || 0,
    classification_incomplete: row.classification_incomplete === true,
  };
}

/**
 * Common options for service methods.
 */
export interface ServiceOpts {
  manager?: EntityManager;
}

/** What the connection views show of an asset: its identity, where it runs, and whether it is a cluster. */
export type AssetSummary = {
  id: string;
  name: string;
  asset_reference: string | null;
  environment: string | null;
  kind: string | null;
  provider: string | null;
  is_cluster: boolean;
};

/** The asset summary every connection view returns, one shape whatever the source row. */
export function assetSummary(asset: {
  id: string;
  name: string;
  asset_reference?: string | null;
  environment?: string | null;
  kind?: string | null;
  provider?: string | null;
  is_cluster?: boolean | null;
}): AssetSummary {
  return {
    id: asset.id,
    name: asset.name,
    asset_reference: asset.asset_reference ?? null,
    environment: asset.environment ?? null,
    kind: asset.kind ?? null,
    provider: asset.provider ?? null,
    is_cluster: !!asset.is_cluster,
  };
}

/**
 * Base class with shared utilities for connection services.
 */
export abstract class ConnectionsBaseService {
  constructor(
    protected readonly connRepo: Repository<Connection>,
    protected readonly connServers: Repository<ConnectionServer>,
    protected readonly connProtocols: Repository<ConnectionProtocol>,
    protected readonly connLegs: Repository<ConnectionLeg>,
    protected readonly assets: Repository<Asset>,
    protected readonly itOpsSettings: ItOpsSettingsService,
  ) {}

  protected getRepo(manager?: EntityManager): Repository<Connection> {
    return manager ? manager.getRepository(Connection) : this.connRepo;
  }

  protected getAssetRepo(manager?: EntityManager): Repository<Asset> {
    return manager ? manager.getRepository(Asset) : this.assets;
  }

  protected getConnServerRepo(manager?: EntityManager): Repository<ConnectionServer> {
    return manager ? manager.getRepository(ConnectionServer) : this.connServers;
  }

  protected getConnProtocolRepo(manager?: EntityManager): Repository<ConnectionProtocol> {
    return manager ? manager.getRepository(ConnectionProtocol) : this.connProtocols;
  }

  protected getLegRepo(manager?: EntityManager): Repository<ConnectionLeg> {
    return manager ? manager.getRepository(ConnectionLeg) : this.connLegs;
  }

  protected getManager(opts?: ServiceOpts): EntityManager {
    return opts?.manager ?? this.connRepo.manager;
  }

  protected ensureTenantId(tenantId?: string): string {
    const normalized = String(tenantId || '').trim();
    if (!normalized) throw new BadRequestException('Tenant context is required');
    return normalized;
  }

  protected normalizeTopology(value: unknown): Topology {
    const v = String(value || '').trim().toLowerCase();
    if (v === 'server_to_server' || v === 'server-to-server') return 'server_to_server';
    if (v === 'multi_server' || v === 'multi-server') return 'multi_server';
    throw new BadRequestException('Invalid topology');
  }

  protected normalizeRequiredText(value: unknown, label: string): string {
    const v = String(value ?? '').trim();
    if (!v) throw new BadRequestException(`${label} is required`);
    return v;
  }

  protected normalizeNullable(value: unknown): string | null {
    if (value == null) return null;
    const v = String(value).trim();
    return v.length === 0 ? null : v;
  }

  protected async resolveConnectionIdentifier(
    identifier: string,
    tenantId: string,
    manager?: EntityManager,
  ): Promise<string> {
    const tenant = this.ensureTenantId(tenantId);
    const normalized = String(identifier || '').trim();
    if (!normalized) throw new NotFoundException('Connection not found');

    const uuidMatch = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalized);
    const referenceMatch = normalized.match(/^(CONN-\d+)(?:-.+)?$/i);
    if (!uuidMatch && !referenceMatch) {
      throw new NotFoundException('Connection not found');
    }

    const mg = manager ?? this.connRepo.manager;
    const lookupValue = uuidMatch ? normalized : referenceMatch?.[1] || normalized;
    const rows: Array<{ id: string }> = await mg.query(
      `SELECT id::text AS id
       FROM connections
       WHERE ${uuidMatch ? 'id = $1' : 'upper(connection_reference) = upper($1)'}
         AND tenant_id = $2
       LIMIT 1`,
      [lookupValue, tenant],
    );
    const id = rows[0]?.id;
    if (!id) throw new NotFoundException('Connection not found');
    return id;
  }

  protected async normalizeLifecycle(
    value: unknown,
    tenantId: string,
    manager?: EntityManager,
    fallback: string = 'active',
    held?: string | null,
  ): Promise<string> {
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, manager);
    const allowed = (settings.lifecycleStates || []).map((item) => item.code);
    const normalized = String(value ?? '').trim();
    const fallbackCode = allowed.includes(fallback) ? fallback : allowed[0] || 'active';
    if (!normalized) return fallbackCode;
    return resolveOfferedCatalogCode(normalized, settings.lifecycleStates || [], { held, what: 'lifecycle', list: 'lifecycleStates' });
  }

  protected normalizeEnvironment(value: unknown): EnvironmentValue {
    const normalized = String(value ?? '').trim().toLowerCase() || 'prod';
    if (!ENVIRONMENTS.includes(normalized as EnvironmentValue)) {
      throw new BadRequestException(`Invalid environment "${value}"`);
    }
    return normalized as EnvironmentValue;
  }

  protected normalizeLifecycleFilters(value: unknown, allowed: string[]): string[] {
    const items: string[] = Array.isArray(value)
      ? (value as any[]).map((v) => String(v ?? ''))
      : typeof value === 'string'
        ? String(value)
            .split(',')
            .map((v) => v.trim())
        : [];
    const normalized = items
      .map((item) => String(item || '').trim().toLowerCase())
      .filter((item) => allowed.includes(item));
    if (normalized.length > 0) return Array.from(new Set(normalized));
    if (allowed.includes('active')) return ['active'];
    return allowed.length > 0 ? [allowed[0]] : ['active'];
  }

  protected async normalizeCriticality(
    value: unknown,
    tenantId: string,
    manager?: EntityManager,
    existing?: string | null,
  ): Promise<string | null> {
    const catalog = await this.itOpsSettings.getClassificationCatalog(tenantId, { manager });
    const code = resolveClassificationOption(value, catalog.businessCriticalityLevels, existing);
    if (value != null && String(value).trim() && code === null) {
      throw new BadRequestException(`Invalid criticality "${value}"`);
    }
    return code;
  }

  protected async normalizeDataClass(
    value: unknown,
    tenantId: string,
    manager?: EntityManager,
    existing?: string | null,
  ): Promise<string | null> {
    const catalog = await this.itOpsSettings.getClassificationCatalog(tenantId, { manager });
    const code = resolveClassificationOption(value, catalog.dataClasses, existing);
    if (value != null && String(value).trim() && code === null) {
      throw new BadRequestException(`Invalid data_class "${value}"`);
    }
    return code;
  }

  protected normalizeContainsPii(value: unknown): boolean {
    if (typeof value === 'boolean') return value;
    if (value === undefined || value === null || String(value).trim() === '') return false;
    const normalized = String(value).trim().toLowerCase();
    if (['true', '1', 'yes', 'y'].includes(normalized)) return true;
    if (['false', '0', 'no', 'n'].includes(normalized)) return false;
    return Boolean(value);
  }

  protected normalizeRiskMode(value: unknown): 'manual' | 'derived' {
    const normalized = String(value ?? '').trim().toLowerCase();
    if (!normalized) return 'manual';
    if (normalized === 'manual' || normalized === 'derived') return normalized;
    throw new BadRequestException(`Invalid risk_mode "${value}"`);
  }

  protected async ensureAsset(id: string, tenantId: string, manager?: EntityManager) {
    const repo = this.getAssetRepo(manager);
    const asset = await repo.findOne({ where: { id } });
    if (!asset) throw new BadRequestException('Asset not found');
    return asset;
  }

  protected async ensureConnection(id: string, tenantId: string, manager?: EntityManager): Promise<Connection> {
    const repo = this.getRepo(manager);
    const conn = await repo.findOne({ where: { id, tenant_id: tenantId } });
    if (!conn) throw new NotFoundException('Connection not found');
    return conn;
  }

  /**
   * The catalog values of a connection follow rule P7 (`resolveOfferedCatalogCode`): a retired value,
   * or one the catalog does not know, only on the connection (or hop) that already holds it (`held`).
   */
  protected async validateEntityCode(code: string, tenantId: string, manager?: EntityManager, held?: string | null) {
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, manager);
    resolveOfferedCatalogCode(code, settings.entities || [], { held, what: 'entity', list: 'entities' });
  }

  protected async normalizeProtocolCodes(
    codes: unknown,
    tenantId: string,
    manager?: EntityManager,
    held?: string[] | null,
  ): Promise<string[]> {
    const arr = Array.isArray(codes) ? codes : [];
    const list = arr.map((c) => String(c || '').trim()).filter(Boolean);
    if (list.length === 0) {
      throw new BadRequestException('At least one protocol is required');
    }
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, manager);
    return resolveOfferedCatalogCodes(list, settings.connectionTypes || [], { held, what: 'protocol', list: 'connectionTypes' });
  }

  /**
   * Normalize connection-level protocols with their optional per-protocol port
   * override. Accepts either the rich form (`[{ code, port_override }]`) or the
   * legacy code-only form (`['https', 'ssh']`, override defaults to null).
   * Deduplicates by code (last occurrence wins for the override) and validates
   * each code against the tenant's configured connection types.
   */
  protected async normalizeProtocols(
    input: unknown,
    tenantId: string,
    manager?: EntityManager,
    held?: string[] | null,
  ): Promise<Array<{ code: string; port_override: string | null }>> {
    const arr = Array.isArray(input) ? input : [];
    const byCode = new Map<string, string | null>();
    for (const item of arr) {
      let code: string;
      let portOverride: string | null;
      if (item && typeof item === 'object') {
        code = String((item as any).code ?? (item as any).connection_type_code ?? '')
          .trim()
          .toLowerCase();
        portOverride = this.normalizeNullable((item as any).port_override);
      } else {
        code = String(item ?? '').trim().toLowerCase();
        portOverride = null;
      }
      if (!code) continue;
      byCode.set(code, portOverride);
    }
    if (byCode.size === 0) {
      throw new BadRequestException('At least one protocol is required');
    }
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, manager);
    const resolved = new Map<string, string | null>();
    for (const [code, portOverride] of byCode.entries()) {
      resolved.set(resolveOfferedCatalogCode(code, settings.connectionTypes || [], { held, what: 'protocol', list: 'connectionTypes' }), portOverride);
    }
    return Array.from(resolved.entries()).map(([code, port_override]) => ({ code, port_override }));
  }

  /**
   * Validate a hop's network function code against the tenant's configured
   * path-hop functions. Accepts null (unclassified hop).
   */
  protected async normalizeHopFunctionCode(
    value: unknown,
    tenantId: string,
    manager?: EntityManager,
    held?: string | null,
  ): Promise<string | null> {
    if (value == null) return null;
    const normalized = String(value).trim();
    if (!normalized) return null;
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, manager);
    return resolveOfferedCatalogCode(normalized, settings.pathHopFunctions || [], { held, what: 'path-hop function', list: 'pathHopFunctions' });
  }

  protected normalizeLegOrderIndex(value: unknown): number {
    const n = Number(value);
    if (!Number.isInteger(n)) throw new BadRequestException('order_index must be an integer');
    if (n < 1) throw new BadRequestException('order_index must be >= 1');
    return n;
  }

  protected async normalizeLegProtocols(codes: unknown, tenantId: string, manager?: EntityManager, held?: string[] | null): Promise<string[]> {
    const list = Array.isArray(codes) ? codes : codes == null ? [] : [codes];
    const normalized = list
      .map((c) => String(c ?? '').trim())
      .filter((c) => c.length > 0);
    if (normalized.length === 0) {
      throw new BadRequestException('At least one protocol is required for each hop');
    }
    const settings = await this.itOpsSettings.getSettingsForWrite(tenantId, manager);
    return resolveOfferedCatalogCodes(normalized, settings.connectionTypes || [], { held, what: 'protocol', list: 'connectionTypes' });
  }

  /**
   * Normalize the equipment for a single hop (asset XOR entity_code, both null OK).
   * The hop's equipment is the intermediary the flow passes through. Source/destination
   * of the surrounding flow are implicit from the hop's position in the path.
   */
  protected async normalizeHopEquipment(
    payload: Partial<{
      equipment_asset_id: unknown;
      equipment_entity_code: unknown;
    }>,
    tenantId: string,
    manager?: EntityManager,
    heldEntity?: string | null,
  ): Promise<Pick<LegInput, 'equipment_asset_id' | 'equipment_entity_code'>> {
    const aid = this.normalizeNullable(payload.equipment_asset_id);
    const eidRaw = this.normalizeNullable(payload.equipment_entity_code);
    const eid = eidRaw ? eidRaw.toLowerCase() : null;
    if (aid && eid) {
      throw new BadRequestException('hop equipment: choose either an asset or an entity, not both');
    }
    if (!aid && !eid) {
      return { equipment_asset_id: null, equipment_entity_code: null };
    }
    if (aid) {
      await this.ensureAsset(aid, tenantId, manager);
      return { equipment_asset_id: aid, equipment_entity_code: null };
    }
    await this.validateEntityCode(eid as string, tenantId, manager, heldEntity);
    return { equipment_asset_id: null, equipment_entity_code: eid };
  }

  /**
   * Gives each hop the asset summary of its equipment, read in one batch in the given tenant.
   * `equipment_asset` is null without an equipment asset (no equipment, or an entity instead).
   */
  protected async attachEquipmentAssets<T extends { equipment_asset_id: string | null }>(
    legs: T[],
    tenantId: string,
    mg: EntityManager,
  ): Promise<Array<T & { equipment_asset: AssetSummary | null }>> {
    const ids = Array.from(
      new Set(legs.map((leg) => leg.equipment_asset_id).filter((id): id is string => !!id)),
    );
    const byId = new Map<string, AssetSummary>();
    if (ids.length > 0) {
      const rows: Array<{
        id: string;
        name: string;
        asset_reference: string | null;
        environment: string | null;
        kind: string | null;
        provider: string | null;
        is_cluster: boolean;
      }> = await mg.query(
        `SELECT id, name, asset_reference, environment, kind, provider, is_cluster
           FROM assets
          WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
        [tenantId, ids],
      );
      for (const row of rows) byId.set(row.id, assetSummary(row));
    }
    return legs.map((leg) => ({
      ...leg,
      equipment_asset: leg.equipment_asset_id ? byId.get(leg.equipment_asset_id) ?? null : null,
    }));
  }

  /**
   * Joins the effective risk of each connection onto a connection query aliased `c`, as `er`.
   * Read the effective values with the EFFECTIVE_RISK expressions.
   *
   * The aggregate is a MATERIALIZED common table expression: it runs once per statement. As a
   * joined subquery the planner could put it on the inner side of a nested loop and re-run it
   * for every connection when the tenant's statistics are stale (a new tenant, a bulk import
   * before autoanalyze), which took seconds for a few hundred connections. `ids`, when given,
   * restricts the aggregate to those connections' links.
   */
  protected async joinEffectiveRisk(
    qb: SelectQueryBuilder<Connection>,
    tenantId: string,
    mg: EntityManager,
    ids?: string[],
  ): Promise<void> {
    const catalog = await this.itOpsSettings.getClassificationCatalog(tenantId, { manager: mg });
    await joinRiskAggregate(qb, mg, tenantId, catalog, ids);
  }

  /**
   * Effective risk values of connections: the stored values for a manual connection, the
   * highest classification of its linked interfaces for a derived one (see EFFECTIVE_RISK).
   */
  protected async computeEffectiveRiskForConnections(
    tenantId: string,
    bases: Array<{ id: string }>,
    mg: EntityManager,
  ): Promise<Map<string, EffectiveRisk>> {
    const ids = Array.from(new Set((bases || []).map((b) => b.id))).filter(Boolean);
    if (ids.length === 0) {
      return new Map();
    }
    const risks = await this.readConnectionRisks(tenantId, ids, mg);
    return new Map([...risks].map(([id, { interface_instance_count, usage_count, link_count, ...risk }]) => [id, risk]));
  }

  /** The effective risk of the connections with their interface instance, usage and link counts. */
  protected async readConnectionRisks(tenantId: string, ids: string[], mg: EntityManager): Promise<Map<string, ConnectionEffectiveRisk>> {
    if (ids.length === 0) return new Map();
    const catalog = await this.itOpsSettings.getClassificationCatalog(tenantId, { manager: mg });
    return readEffectiveRiskOfConnections(mg, tenantId, ids, catalog);
  }

  /**
   * Connection readers keep their normal access to the connection. Only an unrestricted Applications
   * reader sees the links and counts. False withholds them in either view, null preserves the full
   * historical shape and true adds the usage counts.
   */
  protected async interfaceReadAccess(mg: EntityManager, tenantId: string, opts?: ConnectionReadOptions): Promise<boolean | null> {
    const reader = opts?.usageReader ?? opts?.historicalReader;
    if (!reader) return null;
    if (tenantId !== reader.tenantId || !hasLevel(reader, 'infrastructure', 'reader')) throw moduleRightRequired('infrastructure', 'reader');
    const access = await readCrossReadAccess(mg, reader);
    if (!access.applications) return false;
    return opts?.usageReader ? true : null;
  }
}

/** Public reads pass a reader in both projections. The usage reader also requests the usage counts. */
export type ConnectionReadOptions = ServiceOpts & { usageReader?: InterfaceUsageReader; historicalReader?: InterfaceUsageReader };
export type ConnectionTargetOptions = ServiceOpts & { usageReader: InterfaceUsageReader };
export type ConnectionHistoricalOptions = ServiceOpts & { usageReader?: undefined; historicalReader?: undefined };

/** The interface counts of the derived risk; null and withheld for a reader without Applications. */
export type DerivedRiskCounts = {
  derived_interface_count: number | null;
  derived_interface_instance_count: number | null;
  derived_usage_count: number | null;
  derived_link_count: number | null;
  derived_counts_withheld: boolean;
};

/** A historical item with the target projection's counts. */
export type WithDerivedCounts<T> = Omit<T, keyof DerivedRiskCounts> & DerivedRiskCounts;

export function derivedRiskCounts(risk: ConnectionEffectiveRisk | undefined, applications: boolean): DerivedRiskCounts {
  if (!applications) {
    return { derived_interface_count: null, derived_interface_instance_count: null, derived_usage_count: null,
      derived_link_count: null, derived_counts_withheld: true };
  }
  return { derived_interface_count: risk?.derived_interface_count ?? 0, derived_interface_instance_count: risk?.interface_instance_count ?? 0,
    derived_usage_count: risk?.usage_count ?? 0, derived_link_count: risk?.link_count ?? 0, derived_counts_withheld: false };
}

/** Joins the risk aggregate onto a connection query aliased `c`, as `er`, ranked by the given catalog. */
async function joinRiskAggregate(
  qb: SelectQueryBuilder<Connection>,
  mg: EntityManager,
  tenantId: string,
  catalog: ClassificationCatalog,
  ids?: string[],
): Promise<void> {
  const params: Record<string, unknown> = {
    ...await linkedInterfaceRiskParams(mg, tenantId, ids),
    erCritCodes: catalog.businessCriticalityLevels.map((level) => level.code),
    erCritRanks: catalog.businessCriticalityLevels.map((level) => level.rank),
    erClassCodes: catalog.dataClasses.map((level) => level.code),
    erClassRanks: catalog.dataClasses.map((level) => level.rank),
  };
  qb.addCommonTableExpression(LINKED_INTERFACE_RISK_SQL, 'er', { materialized: true });
  qb.leftJoin('er', 'er', 'er.connection_id = c.id');
  qb.setParameters(params);
}

export type ConnectionEffectiveRisk = EffectiveRisk & {
  interface_instance_count: number;
  usage_count: number;
  link_count: number;
};

/**
 * Effective risk of the given connections of the tenant, with their distinct interface instances,
 * usages and physical links. Stateless: the caller reads the classification catalog.
 */
export async function readEffectiveRiskOfConnections(
  mg: EntityManager,
  tenantId: string,
  connectionIds: string[],
  catalog: ClassificationCatalog,
): Promise<Map<string, ConnectionEffectiveRisk>> {
  const ids = [...new Set(connectionIds)];
  if (ids.length === 0) return new Map();
  const qb = mg
    .getRepository(Connection)
    .createQueryBuilder('c')
    .select('c.id', 'id')
    .where('c.tenant_id = :tenantId', { tenantId })
    .andWhere('c.id IN (:...ids)', { ids });
  await joinRiskAggregate(qb, mg, tenantId, catalog, ids);
  selectRiskWithCounts(qb);
  const rows: Array<Record<string, any>> = await qb.getRawMany();
  return new Map(rows.map((row) => [String(row.id), readRiskWithCounts(row)]));
}

/** selectEffectiveRisk, then the interface instance, usage and link counts. */
export function selectRiskWithCounts(qb: SelectQueryBuilder<Connection>): void {
  selectEffectiveRisk(qb);
  qb.addSelect(EFFECTIVE_RISK.interface_instance_count, 'interface_instance_count')
    .addSelect(EFFECTIVE_RISK.usage_count, 'usage_count')
    .addSelect(EFFECTIVE_RISK.link_count, 'link_count');
}

/** Reads the columns added by selectRiskWithCounts from a raw row. */
export function readRiskWithCounts(row: Record<string, any>): ConnectionEffectiveRisk {
  return {
    ...readEffectiveRisk(row),
    interface_instance_count: Number(row.interface_instance_count) || 0,
    usage_count: Number(row.usage_count) || 0,
    link_count: Number(row.link_count) || 0,
  };
}
