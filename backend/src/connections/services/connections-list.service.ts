import { readInterfaceUsage } from '../../interfaces/interface-usage-read';
import { groupBy } from '../../interfaces/interface-deliveries';
import { businessBranches, businessEnds, only, readBusinessSides, type Header } from '../../interfaces/interface-business';
import { lockLinkPaths } from '../../interface-bindings/interface-duplicates';
import { Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { textSortKey } from '../../common/list-sort';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository, SelectQueryBuilder } from 'typeorm';
import { Connection } from '../connection.entity';
import { ConnectionServer } from '../connection-server.entity';
import { ConnectionProtocol } from '../connection-protocol.entity';
import { ConnectionLeg } from '../connection-leg.entity';
import { Asset } from '../../assets/asset.entity';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { effectiveAssignmentsSql } from '../../app-asset-assignments/effective-assignments';
import {
  effectiveConnectionAssetsSql,
  type ConnectionAssetPart,
  type ViaCluster,
} from '../effective-connection-assets';
import { inheritingMembersOf } from '../../app-asset-assignments/cluster-assignment-rules';
import { parsePagination } from '../../common/pagination';
import { compileAgFilterCondition, createParamNameGenerator, escapeLikePattern, FilterTargetConfig } from '../../common/ag-grid-filtering';
import {
  ConnectionsBaseService,
  EFFECTIVE_RISK,
  EFFECTIVE_RISK_RANK,
  EffectiveRisk,
  derivedRiskCounts,
  readRiskWithCounts,
  selectRiskWithCounts,
  ServiceOpts,
  Topology,
  type ConnectionEffectiveRisk,
  type ConnectionHistoricalOptions,
  type ConnectionReadOptions,
  type ConnectionTargetOptions,
  type WithDerivedCounts,
} from './connections-base.service';
import { normalizeBindingLifecycle } from '../../interface-bindings/interface-bindings.service';
import { readConnectionLinks, writeConnectionLinkEffects } from '../../interface-bindings/connection-link-effects';
import { readDeploymentDesignations, type DeploymentDesignation } from '../../app-instances/deployment-designation';
import {
  databaseOrder, linkUsagesOf, type StoredConnectionLink,
} from '../../interface-connection-links/connection-link-usages';
import { flowAddresses, flowValues, readFlowJobs, type InterfaceJob } from '../../interfaces/interface-jobs';

/**
 * Extended Connection type for list items with additional computed fields.
 */
type ListItem = Connection & {
  source_label?: string | null;
  destination_label?: string | null;
  protocols?: string[];
  protocol_labels?: string[];
  multi_server_count?: number;
  source_asset_name?: string | null;
  destination_asset_name?: string | null;
  effective_criticality?: string | null;
  effective_data_class?: string | null;
  effective_contains_pii?: boolean;
  derived_interface_count?: number;
  classification_incomplete?: boolean;
  linked_interface_count?: number;
  asset_roles?: ConnectionAssetRole[];
  inherited?: boolean;
  via_clusters?: ViaCluster[];
  servers?: ConnectionServerRef[];
};

export type ConnectionListItem = ListItem;
/** A list item of the target projection: `linked_interface_count` follows `derived_interface_count`. */
export type TargetConnectionListItem = WithDerivedCounts<Omit<ListItem, 'linked_interface_count'>> & { linked_interface_count: number | null };
export type ConnectionPage<T> = { items: T[]; total: number; page: number; limit: number };
export type HistoricalConnectionMap = Awaited<ReturnType<ConnectionsListService['historicalMap']>>['map'];
type Targeted<M> = M extends { connections: Array<infer C> } ? Omit<M, 'connections'> & { connections: Array<WithDerivedCounts<C>> } : never;
export type TargetConnectionMap = Targeted<HistoricalConnectionMap>;
export type TargetEffectiveRisk = WithDerivedCounts<EffectiveRisk>;

/** A deployment of a usage, with its application's name and APP-n: a screen names it "EAI · Prod". */
type NamedDeployment = DeploymentDesignation & { application_name: string | null; application_reference: string | null };

/** The designations with their applications' names and references, read in one statement of the tenant. */
async function withApplicationNames(mg: EntityManager, tenantId: string, designations: Map<string, DeploymentDesignation>) {
  const applicationIds = [...new Set([...designations.values()].map((d) => d.application_id))];
  const rows: Array<{ id: string; name: string; reference: string | null }> = applicationIds.length ? await mg.query(
    'SELECT id::text AS id, name, sequential_id AS reference FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
    [tenantId, applicationIds],
  ) : [];
  const applications = new Map(rows.map((row) => [row.id, row]));
  return new Map([...designations].map(([id, d]): [string, NamedDeployment] => {
    const application = applications.get(d.application_id);
    return [id, { ...d, application_name: application?.name ?? null, application_reference: application?.reference ?? null }];
  }));
}

/** The usage of a link (target projection): the interface's historical fields and the usage's effective values. */
function usageItem(r: LinkRow, designations: Map<string, NamedDeployment>) {
  const { interface_id, interface_reference, interface_code, interface_name, interface_lifecycle, interface_criticality,
    interface_data_class, interface_contains_pii, source_application_id, target_application_id } = r;
  return {
    interface_binding_id: r.binding_id, interface_id, interface_reference, interface_code, interface_name, interface_lifecycle,
    interface_criticality, interface_data_class, interface_contains_pii, source_application_id, target_application_id,
    interface_instance_id: r.interface_instance_id, interface_instance_name: r.interface_instance_name,
    environment: r.environment, leg_type: r.leg_type, binding_status: normalizeBindingLifecycle(r.binding_status),
    source_deployment: (r.source_instance_id && designations.get(r.source_instance_id)) || null,
    target_deployment: (r.target_instance_id && designations.get(r.target_instance_id)) || null,
  };
}
export type ConnectionLinkUsageItem = ReturnType<typeof usageItem>;
export type ConnectionPhysicalLink = {
  id: string;
  notes: string | null;
  usage: ConnectionLinkUsageItem;
};
type Withheld = { items: never[]; withheld: 'applications' };
/** A reader without Applications: the interface side is empty and flagged, never read as none. */
const withheld = (): Withheld => ({ items: [], withheld: 'applications' });
export type TargetInterfaceLinks = Withheld | {
  items: ConnectionPhysicalLink[];
  withheld: null;
  interface_count: number;
  interface_instance_count: number;
  usage_count: number;
  link_count: number;
};
export type HistoricalInterfaceLinks = Awaited<ReturnType<ConnectionsListService['historicalInterfaceLinks']>>;
export type HistoricalLinkOptions = { items: Array<LinkOption> };
export type TargetLinkOptions = Withheld | { items: Array<LinkOption<NamedDeployment> & OptionOwner>; withheld: null };
type OptionOwner = {
  interface_instance_id: string | null;
  interface_instance_name: string | null;
};
type LinkOption<D extends DeploymentDesignation = DeploymentDesignation> = ReturnType<typeof linkOption<D>>;

/** One row per link of a connection, with the usage's effective values. */
export type LinkRow = {
  link_id: string;
  notes: string | null;
  binding_id: string;
  interface_instance_id: string | null;
  interface_instance_name: string | null;
  environment: string | null;
  binding_status: string | null;
  leg_type: string | null;
  order_index: number | null;
  source_endpoint: string | null;
  target_endpoint: string | null;
  integration_pattern: string | null;
  interface_id: string | null;
  interface_reference: string | null;
  interface_code: string | null;
  interface_name: string | null;
  interface_lifecycle: string | null;
  interface_criticality: string | null;
  interface_data_class: string | null;
  interface_contains_pii: boolean | null;
  source_application_id: string | null;
  target_application_id: string | null;
  source_instance_id: string | null;
  target_instance_id: string | null;
};

/** The addresses of the flow's jobs, one per line, and its distinct patterns: one row per flow, whatever its number of jobs. */
const flowDetails = (jobs: InterfaceJob[], leg?: Record<string, any> | null) => ({
  source_endpoint: flowAddresses(jobs, 'source_addresses'), target_endpoint: flowAddresses(jobs, 'target_addresses'),
  integration_pattern: leg ? flowValues('integration_pattern', jobs, leg).join(', ') || null : null,
});

/**
 * The physical links of the connection and their usages, in the tenant; the order of the historical rows, then ids.
 * The links, then each table by ids, put together here: joined to the usages of the workspace, a planner with stale
 * statistics reads a whole table for each usage.
 */
export async function readLinkRows(mg: EntityManager, tenantId: string, connectionId: string): Promise<LinkRow[]> {
  const links: StoredConnectionLink[] = await mg.query(`SELECT x.id, x.connection_id, x.notes, x.interface_binding_id
    FROM interface_connection_links x WHERE x.tenant_id = $1 AND x.connection_id = $2`, [tenantId, connectionId]);
  const ids = (values: unknown[]) => [...new Set(values.filter(Boolean))];
  // Each read runs even for no id: as many statements whatever the links of the connection are made of.
  const byId = async (sql: string, values: unknown[]) => new Map<string, Record<string, any>>(
    (await mg.query(sql, [tenantId, ids(values)])).map((row: Record<string, any>) => [row.id, row]));
  const bindings = [...(await byId(`SELECT b.id, b.interface_id, b.interface_instance_id, b.environment,
      b.interface_leg_id, b.status,
      b.source_instance_id::text AS source_instance_id, b.target_instance_id::text AS target_instance_id
    FROM interface_bindings b WHERE b.tenant_id = $1 AND b.id = ANY($2::uuid[])`, links.map((x) => x.interface_binding_id))).values(),
  ] as Array<Record<string, any> & { id: string }>;
  const legs = await byId('SELECT l.id, l.leg_type, l.order_index, l.integration_pattern FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($2::uuid[])',
    bindings.map((b) => b.interface_leg_id));
  const intfs = await byId(`SELECT i.id, i.interface_reference, i.interface_id AS interface_code, i.name, i.lifecycle, i.criticality, i.data_class,
      i.contains_pii, i.source_application_id, i.target_application_id, i.integration_route_type
    FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, bindings.map((b) => b.interface_id));
  const sides = await readBusinessSides(mg, tenantId, [...intfs.values()] as Header[]);
  const instances = await byId('SELECT p.id, p.name FROM interface_instances p WHERE p.tenant_id = $1 AND p.id = ANY($2::uuid[])',
    bindings.map((b) => b.interface_instance_id));
  const jobs = await readFlowJobs(mg, tenantId, bindings.map((b) => b.id), 'binding_id');
  const rows: LinkRow[] = linkUsagesOf(links, bindings).map(({ link, binding: b }) => {
    const l = legs.get(b.interface_leg_id);
    const i = intfs.get(b.interface_id);
    const ends = sides.get(b.interface_id);
    return {
      link_id: link.id, notes: link.notes, binding_id: b.id, interface_instance_id: b.interface_instance_id ?? null,
      interface_instance_name: (b.interface_instance_id && instances.get(b.interface_instance_id)?.name) ?? null, environment: b.environment ?? null,
      binding_status: b.status ?? null, ...flowDetails(jobs.get(b.id) ?? [], l),
      leg_type: l?.leg_type ?? null,
      order_index: l?.order_index ?? null, interface_id: i?.id ?? null, interface_reference: i?.interface_reference ?? null,
      interface_code: i?.interface_code ?? null, interface_name: i?.name ?? null, interface_lifecycle: i?.lifecycle ?? null,
      interface_criticality: i?.criticality ?? null, interface_data_class: i?.data_class ?? null, interface_contains_pii: i?.contains_pii ?? null,
      source_application_id: ends?.sources.length === 1 ? ends.sources[0] : null,
      target_application_id: ends?.targets.length === 1 ? ends.targets[0] : null,
      source_instance_id: b.source_instance_id ?? null, target_instance_id: b.target_instance_id ?? null,
    };
  });
  // The other end of a shared middleware deployment depends on this occurrence's
  // contributions. A header can still describe a historical single route.
  const mixed = new Set([...sides].filter(([, i]) => i.sources.length > 1 || i.targets.length > 1).map(([id]) => id));
  if (mixed.size) {
    const { local, paths } = await readInterfaceUsage(mg, tenantId, [...mixed]);
    const definitions = groupBy(local ?? [], leg => leg.interface_id);
    const byBinding = groupBy(paths.flatMap(path => {
      const row = sides.get(path.interface_id)!;
      const ends = businessEnds({ source_application_id: only(row.sources), target_application_id: only(row.targets) },
        definitions.get(path.interface_id) ?? [], path.excluded_leg_ids);
      return businessBranches(ends, path).flatMap(({ pair, ids }) => ids.map(id => ({ id, pair })));
    }), value => value.id);
    for (const row of rows) {
      if (!row.interface_id || !mixed.has(row.interface_id) || !row.binding_id) continue;
      const matches = byBinding.get(row.binding_id) ?? [];
      row.source_application_id = only(matches.map(m => m.pair.source_application_id));
      row.target_application_id = only(matches.map(m => m.pair.target_application_id));
    }
  }
  const order = await databaseOrder(mg, [['text', rows.map((r) => r.interface_name)], ['text', rows.map((r) => r.environment)],
    ['int', rows.map((r) => r.order_index)], ['uuid', rows.map((r) => r.link_id)], ['uuid', rows.map((r) => r.binding_id)]]);
  return order.map((at) => rows[at]);
}

type OptionRow = {
  binding_id: string;
  interface_id: string;
  interface_reference: string;
  interface_code: string;
  interface_name: string;
  environment: string;
  leg_type: string;
  source_endpoint: string | null;
  target_endpoint: string | null;
  pattern: string | null;
  binding_status: string;
  source_instance_id: string;
  target_instance_id: string;
} & Omit<OptionOwner, 'owner'>;

function linkOption<D extends DeploymentDesignation>(r: OptionRow, designations: Map<string, D>) {
  return {
    binding_id: r.binding_id,
    interface_id: r.interface_id,
    interface_reference: r.interface_reference,
    interface_code: r.interface_code,
    interface_name: r.interface_name,
    environment: r.environment,
    leg_type: r.leg_type,
    source_endpoint: r.source_endpoint,
    target_endpoint: r.target_endpoint,
    pattern: r.pattern,
    binding_status: normalizeBindingLifecycle(r.binding_status),
    source_deployment: designations.get(r.source_instance_id) ?? null,
    target_deployment: designations.get(r.target_instance_id) ?? null,
  };
}

/** One stored or inherited place a connection names the asset in (the Network tab). */
type ConnectionAssetRole = {
  part: ConnectionAssetPart;
  hop_order: number | null;
  inherited: boolean;
  via_clusters: ViaCluster[];
};

/** A server named on a multi-server connection, as the Network tab lists it. */
type ConnectionServerRef = { id: string; name: string; asset_reference: string | null; is_cluster: boolean };

const PART_ORDER: Record<ConnectionAssetPart, number> = { source: 0, destination: 1, server: 2, hop: 3 };

/** Grid columns the connections list filters on; the risk columns read the effective values. */
const CONNECTION_FILTER_TARGETS: Record<string, FilterTargetConfig> = {
  connection_reference: { expression: 'c.connection_reference' },
  name: { expression: 'c.name' },
  topology: { expression: 'c.topology' },
  lifecycle: { expression: 'c.lifecycle' },
  risk_mode: { expression: 'c.risk_mode' },
  created_at: { expression: 'c.created_at', dataType: 'date' },
  criticality: { expression: EFFECTIVE_RISK.criticality },
  data_class: { expression: EFFECTIVE_RISK.data_class },
  contains_pii: { expression: EFFECTIVE_RISK.contains_pii, dataType: 'boolean' },
};

/** Sort keys; the reference sorts by its number (CONN-2 before CONN-10), criticality and data class sort by their catalog rank, from the least severe up. */
const CONNECTION_SORT_EXPRESSIONS: Record<string, string> = {
  connection_reference: `CAST(NULLIF(substring(c.connection_reference FROM '([0-9]+)$'), '') AS integer)`,
  name: 'c.name',
  topology: 'c.topology',
  lifecycle: 'c.lifecycle',
  criticality: EFFECTIVE_RISK_RANK.criticality,
  data_class: EFFECTIVE_RISK_RANK.data_class,
  contains_pii: EFFECTIVE_RISK.contains_pii,
  created_at: 'c.created_at',
  updated_at: 'c.updated_at',
};

/** The connection list columns that sort alphabetically. */
const CONNECTION_TEXT_SORTS = new Set(['name']);

/**
 * Service for listing, filtering, and querying connections.
 */
@Injectable()
export class ConnectionsListService extends ConnectionsBaseService {
  constructor(
    @InjectRepository(Connection) connRepo: Repository<Connection>,
    @InjectRepository(ConnectionServer) connServers: Repository<ConnectionServer>,
    @InjectRepository(ConnectionProtocol) connProtocols: Repository<ConnectionProtocol>,
    @InjectRepository(ConnectionLeg) connLegs: Repository<ConnectionLeg>,
    @InjectRepository(Asset) assets: Repository<Asset>,
    itOpsSettings: ItOpsSettingsService,
  ) {
    super(connRepo, connServers, connProtocols, connLegs, assets, itOpsSettings);
  }

  /**
   * Enrich list items with protocols, counts, asset names, and labels.
   */
  private async enrichListItems(
    itemsRaw: Connection[],
    tenant: string,
    mg: EntityManager,
    effectiveRiskMap?: Map<string, EffectiveRisk>,
  ): Promise<ListItem[]> {
    if (itemsRaw.length === 0) return [];

    const ids = itemsRaw.map((i) => i.id);

    // Fetch protocols for the connections
    const protoRows: Array<{ connection_id: string; connection_type_code: string }> = await mg.query(
      `SELECT connection_id, connection_type_code FROM connection_protocols WHERE tenant_id = $1 AND connection_id = ANY($2)`,
      [tenant, ids],
    );
    const protoMap = new Map<string, string[]>();
    for (const row of protoRows) {
      const list = protoMap.get(row.connection_id) || [];
      list.push(row.connection_type_code);
      protoMap.set(row.connection_id, list);
    }

    // Fetch multi-server counts
    const countRows: Array<{ connection_id: string; c: string }> = await mg.query(
      `SELECT connection_id, COUNT(*)::text as c FROM connection_servers WHERE tenant_id = $1 AND connection_id = ANY($2) GROUP BY connection_id`,
      [tenant, ids],
    );
    const countMap = new Map<string, number>(countRows.map((r) => [r.connection_id, Number(r.c)]));

    // Collect asset IDs to resolve names for source/destination
    const assetIds = Array.from(
      new Set(
        itemsRaw
          .flatMap((c) => [c.source_asset_id, c.destination_asset_id])
          .filter(Boolean) as string[],
      ),
    );
    let assetMap = new Map<string, { name: string; environment: string; kind: string; provider: string }>();
    if (assetIds.length > 0) {
      const rows: Array<{ id: string; name: string; environment: string; kind: string; provider: string }> =
        await mg.query(
          `SELECT id, name, environment, kind, provider FROM assets WHERE tenant_id = $1 AND id = ANY($2)`,
          [tenant, assetIds],
        );
      assetMap = new Map(rows.map((r) => [r.id, r]));
    }

    const settings = await this.itOpsSettings.getSettings(tenant, { manager: mg });
    const entitiesMap = new Map((settings.entities || []).map((e: any) => [String(e.code), e.label || e.code]));
    const connTypeMap = new Map(
      (settings.connectionTypes || []).map((ct: any) => [String(ct.code), `${ct.label}`]),
    );

    return itemsRaw.map((c) => {
      const protocols = protoMap.get(c.id) || [];
      const protocol_labels = protocols.map((code) => connTypeMap.get(code) || code);
      const source_asset_name = c.source_asset_id ? assetMap.get(c.source_asset_id || '')?.name || null : null;
      const destination_asset_name = c.destination_asset_id
        ? assetMap.get(c.destination_asset_id || '')?.name || null
        : null;
      const source_label = c.source_asset_id
        ? source_asset_name
        : c.source_entity_code
          ? entitiesMap.get(c.source_entity_code) || c.source_entity_code
          : null;
      const destination_label = c.destination_asset_id
        ? destination_asset_name
        : c.destination_entity_code
          ? entitiesMap.get(c.destination_entity_code) || c.destination_entity_code
          : null;
      const effective = effectiveRiskMap?.get(c.id);
      return {
        ...c,
        // Backwards compatibility aliases
        source_server_id: c.source_asset_id,
        destination_server_id: c.destination_asset_id,
        protocols,
        protocol_labels,
        source_label,
        destination_label,
        source_asset_name,
        destination_asset_name,
        multi_server_count: countMap.get(c.id) || 0,
        // Distinct linked interfaces, the count the effective risk aggregate already made.
        linked_interface_count: effective?.derived_interface_count ?? 0,
        effective_criticality: effective ? effective.effective_criticality : c.criticality,
        effective_data_class: effective ? effective.effective_data_class : c.data_class,
        effective_contains_pii: effective?.effective_contains_pii ?? c.contains_pii,
        derived_interface_count: effective?.derived_interface_count ?? 0,
        classification_incomplete: effective?.classification_incomplete ?? false,
      };
    });
  }

  /**
   * The tenant's connections matching the quick search and the grid's filter model, with the
   * effective risk joined. `list` and `listIds` both start from it, so the rows and the
   * prev/next ids always agree. Risk columns filter and sort on the effective values, which
   * are what the list shows.
   */
  private async buildFilteredQuery(tenant: string, query: any, mg: EntityManager): Promise<SelectQueryBuilder<Connection>> {
    const { q, filters } = parsePagination(query);
    const qb = mg.getRepository(Connection).createQueryBuilder('c').where('c.tenant_id = :listTenant', { listTenant: tenant });
    await this.joinEffectiveRisk(qb, tenant, mg);

    // Single-value query parameters, as the grid's set filter on the same column.
    const legacy: Record<string, unknown> = {};
    if (query.topology) legacy.topology = this.normalizeTopology(query.topology);
    if (query.lifecycle) legacy.lifecycle = String(query.lifecycle || '').trim().toLowerCase();
    if (query.criticality) legacy.criticality = await this.normalizeCriticality(query.criticality, tenant, mg);
    if (query.data_class) legacy.data_class = await this.normalizeDataClass(query.data_class, tenant, mg);
    if (query.contains_pii !== undefined) legacy.contains_pii = String(this.normalizeContainsPii(query.contains_pii));

    const models: Array<[string, any]> = [
      ...Object.entries(filters && typeof filters === 'object' ? filters : {}),
      ...Object.entries(legacy).map(([field, value]): [string, any] => [field, { filterType: 'set', values: [value] }]),
    ];
    const nextParam = createParamNameGenerator('cfl');
    for (const [field, model] of models) {
      const target = CONNECTION_FILTER_TARGETS[field];
      if (!target) continue;
      const condition = compileAgFilterCondition(model, target, nextParam);
      // Parenthesized, so no condition can widen the tenant predicate above.
      if (condition) qb.andWhere(`(${condition.sql})`, condition.params);
    }

    // The connections that name a server of one of these deployments, clusters read as everywhere else.
    if (query.deployments) {
      const servers = `ARRAY(SELECT near_a.asset_id FROM (${effectiveAssignmentsSql({ tenant: ':listTenant', instances: ':nearDeployments' })}) near_a)`;
      qb.andWhere(`c.id IN (SELECT near_c.connection_id FROM (${effectiveConnectionAssetsSql({ tenant: ':listTenant', assets: servers })}) near_c)`,
      { nearDeployments: String(query.deployments).split(',').filter((id) => isUUID(id)) });
    }

    if (q) {
      // The typed value is read as it is: `\`, `%` and `_` are characters of it.
      qb.andWhere('(c.connection_reference ILIKE :listQ OR c.name ILIKE :listQ)', { listQ: `%${escapeLikePattern(q)}%` });
    }
    return qb;
  }

  /** Orders a query built by buildFilteredQuery; the id breaks ties so pages never overlap. */
  private async applySort(qb: SelectQueryBuilder<Connection>, sort: { field: string; direction: string }, mg: EntityManager): Promise<void> {
    const field = CONNECTION_SORT_EXPRESSIONS[sort.field] ? sort.field : 'created_at';
    const direction = sort.direction === 'ASC' ? 'ASC' : 'DESC';
    // Parenthesized: TypeORM would take a bare `c.name` for the entity column and rename it.
    // Text alphabetically, case and accents ignored (`textSortKey`).
    const expression = `(${CONNECTION_SORT_EXPRESSIONS[field]})`;
    qb.addSelect(CONNECTION_TEXT_SORTS.has(field) ? (await textSortKey(mg))(expression) : expression, 'list_sort_key');
    qb.orderBy('list_sort_key', direction, 'NULLS LAST').addOrderBy('c.id', 'ASC');
  }

  /** List connections with filtering, sorting, and pagination; with a usage reader, the counts of their derived risk too. */
  list(tenantId: string, query: any, opts: ConnectionTargetOptions): Promise<ConnectionPage<TargetConnectionListItem>>;
  list(tenantId: string, query: any, opts?: ConnectionHistoricalOptions): Promise<ConnectionPage<ListItem>>;
  list(tenantId: string, query: any, opts?: ConnectionReadOptions): Promise<ConnectionPage<ListItem | TargetConnectionListItem>>;
  async list(tenantId: string, query: any, opts?: ConnectionReadOptions) {
    const tenant = this.ensureTenantId(tenantId);
    const repo = this.getRepo(opts?.manager);
    const mg = opts?.manager ?? repo.manager;
    const applications = await this.interfaceReadAccess(mg, tenant, opts);
    const { page, limit, skip, sort } = parsePagination(query);
    const qb = await this.buildFilteredQuery(tenant, query, mg);
    const total = await qb.clone().getCount();

    selectRiskWithCounts(qb);
    await this.applySort(qb, sort, mg);
    // One row per connection (the risk join is grouped by connection), so offset/limit page exactly.
    qb.offset(skip).limit(limit);
    const { entities: itemsRaw, raw } = await qb.getRawAndEntities();
    if (itemsRaw.length === 0) {
      return { items: [], total, page, limit };
    }

    const effectiveRiskMap = new Map(raw.map((row: Record<string, any>) => [String(row.c_id), readRiskWithCounts(row)]));
    const items = await this.enrichListItems(itemsRaw, tenant, mg, effectiveRiskMap);

    return { items: withListCounts(items, effectiveRiskMap, applications), total, page, limit };
  }

  async listIds(tenantId: string, query: any, opts?: ServiceOpts): Promise<{ ids: string[]; refs: string[]; total: number }> {
    const tenant = this.ensureTenantId(tenantId);
    const repo = this.getRepo(opts?.manager);
    const mg = opts?.manager ?? repo.manager;
    const { sort } = parsePagination(query);
    const qb = await this.buildFilteredQuery(tenant, query, mg);
    const total = await qb.clone().getCount();
    const limit = Math.min(Math.max(Number(query?.limit) || 10000, 1), 10000);
    qb.select('c.id', 'id').addSelect('c.connection_reference', 'ref');
    await this.applySort(qb, sort, mg);
    const rows: Array<{ id: string; ref: string | null }> = await qb.limit(limit).getRawMany();
    const ids = rows.map((row) => row.id);
    const refs = rows.map((row) => row.ref || row.id);
    return { ids, refs, total };
  }

  /** Effective risk of the given connections, keyed by id (the AI aggregate groups on it); with a usage reader, its counts. */
  effectiveRiskByIds(tenantId: string, ids: string[], opts: ConnectionTargetOptions): Promise<Map<string, TargetEffectiveRisk>>;
  effectiveRiskByIds(tenantId: string, ids: string[], opts?: ConnectionHistoricalOptions): Promise<Map<string, EffectiveRisk>>;
  effectiveRiskByIds(tenantId: string, ids: string[], opts?: ConnectionReadOptions): Promise<Map<string, EffectiveRisk | TargetEffectiveRisk>>;
  async effectiveRiskByIds(tenantId: string, ids: string[], opts?: ConnectionReadOptions) {
    const tenant = this.ensureTenantId(tenantId);
    const mg = opts?.manager ?? this.getRepo().manager;
    const applications = await this.interfaceReadAccess(mg, tenant, opts);
    if (applications === null) return this.computeEffectiveRiskForConnections(tenant, ids.map((id) => ({ id })), mg);
    const risks = await this.readConnectionRisks(tenant, [...new Set(ids)].filter(Boolean), mg);
    return new Map([...risks].map(([id, { interface_instance_count, usage_count, link_count, ...risk }]) =>
      [id, { ...risk, ...derivedRiskCounts(risks.get(id), applications) }]));
  }

  /**
   * Distinct effective criticality and data class values of the tenant's connections, for the
   * fields asked in `query.fields` (comma separated). Other fields are not answered here.
   */
  async listFilterValues(
    tenantId: string,
    query: { fields?: string },
    opts?: ServiceOpts,
  ): Promise<Record<string, Array<string | null>>> {
    const tenant = this.ensureTenantId(tenantId);
    const mg = opts?.manager ?? this.getRepo().manager;
    const fields = String(query?.fields ?? '')
      .split(',')
      .map((field) => field.trim())
      .filter((field): field is 'criticality' | 'data_class' => field === 'criticality' || field === 'data_class');
    const result: Record<string, Array<string | null>> = {};
    for (const field of Array.from(new Set(fields))) {
      const qb = mg.getRepository(Connection).createQueryBuilder('c').where('c.tenant_id = :listTenant', { listTenant: tenant });
      await this.joinEffectiveRisk(qb, tenant, mg);
      qb.select(EFFECTIVE_RISK[field], 'value').distinct(true).orderBy('value', 'ASC', 'NULLS LAST');
      const rows: Array<{ value: string | null }> = await qb.getRawMany();
      result[field] = rows.map((row) => (row.value == null || row.value === '' ? null : String(row.value)));
    }
    return result;
  }

  /** List connections associated with a specific asset; with a usage reader, the counts of their derived risk too. */
  listByAsset(assetId: string, tenantId: string, opts: ConnectionTargetOptions): Promise<{ items: TargetConnectionListItem[]; total: number }>;
  listByAsset(assetId: string, tenantId: string, opts?: ConnectionHistoricalOptions): Promise<{ items: ListItem[]; total: number }>;
  listByAsset(assetId: string, tenantId: string, opts?: ConnectionReadOptions):
    Promise<{ items: Array<ListItem | TargetConnectionListItem>; total: number }>;
  async listByAsset(assetId: string, tenantId: string, opts?: ConnectionReadOptions) {
    const tenant = this.ensureTenantId(tenantId);
    const aid = this.normalizeRequiredText(assetId, 'assetId');
    const mg = opts?.manager ?? this.connRepo.manager;
    const applications = await this.interfaceReadAccess(mg, tenant, opts);

    // The effective rows of this asset: its named places (an endpoint, a server, the equipment of
    // a hop) and the places its clusters carry. The rest of the item is unchanged.
    const rows: Array<{
      connection_id: string;
      part: ConnectionAssetPart;
      hop_order: number | null;
      inherited: boolean;
      via_clusters: ViaCluster[];
    }> = await mg.query(
      `SELECT e.connection_id, e.part, e.hop_order, e.inherited, e.via_clusters
         FROM (${effectiveConnectionAssetsSql({ tenant: '$1', assets: '$2' })}) e`,
      [tenant, [aid]],
    );

    if (!rows || rows.length === 0) {
      return { items: [], total: 0 };
    }

    const ids = Array.from(new Set(rows.map((r) => r.connection_id)));
    const repo = this.getRepo(opts?.manager);
    const itemsRaw = await repo.find({
      where: { id: In(ids), tenant_id: tenant } as any,
      order: { created_at: 'DESC' },
    });
    if (itemsRaw.length === 0) {
      return { items: [], total: 0 };
    }
    const effectiveRiskMap = await this.readConnectionRisks(tenant, itemsRaw.map((c) => c.id), mg);
    const items = await this.enrichListItems(itemsRaw, tenant, mg, effectiveRiskMap);
    await this.attachNetworkTab(tenant, items, rows, mg);
    return { items: withListCounts(items, effectiveRiskMap, applications), total: items.length };
  }

  /**
   * The Network tab of one asset: its `asset_roles` (sorted source, destination, server, hop, then
   * hop order, direct before inherited), its `inherited` and union `via_clusters`, and the named
   * servers of its multi-server connections.
   */
  private async attachNetworkTab(
    tenant: string,
    items: ListItem[],
    rows: Array<{
      connection_id: string;
      part: ConnectionAssetPart;
      hop_order: number | null;
      inherited: boolean;
      via_clusters: ViaCluster[];
    }>,
    mg: EntityManager,
  ): Promise<void> {
    const rolesByConnection = new Map<string, ConnectionAssetRole[]>();
    for (const row of rows) {
      const roles = rolesByConnection.get(row.connection_id) ?? [];
      roles.push({
        part: row.part,
        hop_order: row.hop_order,
        inherited: row.inherited,
        via_clusters: row.via_clusters,
      });
      rolesByConnection.set(row.connection_id, roles);
    }

    const multiServerIds = items.filter((item) => item.topology === 'multi_server').map((item) => item.id);
    const serversByConnection = new Map<string, ConnectionServerRef[]>();
    if (multiServerIds.length > 0) {
      const serverRows: Array<ConnectionServerRef & { connection_id: string }> = await mg.query(
        `SELECT cs.connection_id, a.id, a.name, a.asset_reference, a.is_cluster
           FROM connection_servers cs
           JOIN assets a ON a.tenant_id = cs.tenant_id AND a.id = cs.asset_id
          WHERE cs.tenant_id = $1 AND cs.connection_id = ANY($2::uuid[])
          ORDER BY a.name, a.id`,
        [tenant, multiServerIds],
      );
      for (const row of serverRows) {
        const servers = serversByConnection.get(row.connection_id) ?? [];
        servers.push({ id: row.id, name: row.name, asset_reference: row.asset_reference, is_cluster: !!row.is_cluster });
        serversByConnection.set(row.connection_id, servers);
      }
    }

    for (const item of items) {
      const roles = (rolesByConnection.get(item.id) ?? []).sort(
        (a, b) =>
          PART_ORDER[a.part] - PART_ORDER[b.part] ||
          (a.hop_order ?? 0) - (b.hop_order ?? 0) ||
          Number(a.inherited) - Number(b.inherited),
      );
      const viaById = new Map<string, ViaCluster>();
      for (const role of roles) {
        for (const via of role.via_clusters) viaById.set(via.id, via);
      }
      item.asset_roles = roles;
      item.inherited = roles.length > 0 && roles.every((role) => role.inherited);
      item.via_clusters = Array.from(viaById.values()).sort(
        (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
      );
      item.servers = item.topology === 'multi_server' ? serversByConnection.get(item.id) ?? [] : [];
    }
  }

  /**
   * Backwards compatibility alias for listByAsset.
   */
  async listByServer(serverId: string, tenantId: string, opts?: ConnectionReadOptions) {
    return this.listByAsset(serverId, tenantId, opts);
  }

  /**
   * The interface links of a connection: one flat row per link. With a usage reader,
   * one item per link with its usage and the distinct counts; withheld without Applications.
   */
  listInterfaceLinks(connectionId: string, tenantId: string, opts: ConnectionTargetOptions): Promise<TargetInterfaceLinks>;
  listInterfaceLinks(connectionId: string, tenantId: string, opts?: ConnectionHistoricalOptions): Promise<HistoricalInterfaceLinks>;
  listInterfaceLinks(connectionId: string, tenantId: string, opts?: ConnectionReadOptions):
    Promise<HistoricalInterfaceLinks | TargetInterfaceLinks>;
  async listInterfaceLinks(connectionId: string, tenantId: string, opts?: ConnectionReadOptions) {
    const tenant = this.ensureTenantId(tenantId);
    const mg = opts?.manager ?? this.connRepo.manager;
    const applications = await this.interfaceReadAccess(mg, tenant, opts);
    // Existence first: an unknown connection, or another tenant's, is not found for every reader.
    await this.ensureConnection(connectionId, tenant, mg);
    if (applications === false) return withheld();
    const rows = await readLinkRows(mg, tenant, connectionId);
    // Each binding names its deployments, with the pieces of their labels: one environment may hold several.
    const designations = await readDeploymentDesignations(mg, tenant, rows.flatMap((r) => [r.source_instance_id, r.target_instance_id]));
    if (applications === null) return this.historicalInterfaceLinks(rows, designations);
    const named = await withApplicationNames(mg, tenant, designations);
    const items = rows.map((r): ConnectionPhysicalLink => ({ id: r.link_id, notes: r.notes, usage: usageItem(r, named) }));
    const usages = items.map((link) => link.usage);
    const distinct = (values: Array<string | null>) => new Set(values.filter(Boolean)).size;
    const result: TargetInterfaceLinks = {
      items, withheld: null, interface_count: distinct(usages.map((u) => u.interface_id)),
      interface_instance_count: distinct(usages.map((u) => u.interface_instance_id)),
      usage_count: distinct(usages.map((u) => u.interface_binding_id)), link_count: items.length,
    };
    return result;
  }

  /** The historical rows: a usage with its leg and interface, as the former inner joins kept it. */
  private historicalInterfaceLinks(rows: LinkRow[], designations: Map<string, DeploymentDesignation>) {
    return {
      items: rows.filter((r) => r.leg_type && r.interface_id).map((r) => ({
        id: r.link_id,
        binding_id: r.binding_id,
        interface_id: r.interface_id!,
        interface_reference: r.interface_reference!,
        interface_code: r.interface_code!,
        interface_name: r.interface_name!,
        environment: r.environment!,
        leg_type: r.leg_type!,
        source_endpoint: r.source_endpoint,
        target_endpoint: r.target_endpoint,
        pattern: r.integration_pattern,
        binding_status: normalizeBindingLifecycle(r.binding_status),
        interface_lifecycle: r.interface_lifecycle!,
        interface_criticality: r.interface_criticality,
        interface_data_class: r.interface_data_class,
        interface_contains_pii: r.interface_contains_pii!,
        source_application_id: r.source_application_id!,
        target_application_id: r.target_application_id!,
        source_deployment: designations.get(r.source_instance_id!) ?? null,
        target_deployment: designations.get(r.target_instance_id!) ?? null,
      })),
    };
  }

  /**
   * The bindings a link could still be set on, in the tenant (link picker source). A binding already
   * linked to the connection is left out before the limit. With a usage reader, each option also names its instance.
   */
  listInterfaceLinkOptions(connectionId: string, tenantId: string, query: any, opts: ConnectionTargetOptions): Promise<TargetLinkOptions>;
  listInterfaceLinkOptions(connectionId: string, tenantId: string, query: any, opts?: ConnectionHistoricalOptions):
    Promise<HistoricalLinkOptions>;
  listInterfaceLinkOptions(connectionId: string, tenantId: string, query: any, opts?: ConnectionReadOptions):
    Promise<HistoricalLinkOptions | TargetLinkOptions>;
  async listInterfaceLinkOptions(connectionId: string, tenantId: string, query: any, opts?: ConnectionReadOptions) {
    const tenant = this.ensureTenantId(tenantId);
    const mg = opts?.manager ?? this.connRepo.manager;
    const applications = await this.interfaceReadAccess(mg, tenant, opts);
    // Existence first: an unknown connection, or another tenant's, is not found for every reader.
    await this.ensureConnection(connectionId, tenant, mg);
    if (applications === false) return withheld();

    const q = String(query?.q || '').trim();
    const limit = Math.min(Math.max(Number(query?.limit) || 50, 1), 200);

    // The typed value is read as it is: `\`, `%` and `_` are characters of it.
    const pattern = q ? `%${escapeLikePattern(q)}%` : null;
    // One table at a time by ids, the options chosen here: joined, a planner with stale statistics reads the legs and the
    // interfaces of the workspace for each usage. `hit`: the row holds the text looked for.
    const rowsOf = <T>(sql: string, ...params: unknown[]): Promise<T[]> => mg.query(sql, [tenant, ...params]);
    const byId = async <T extends { id: string }>(sql: string, ids: Array<string | null>, ...params: unknown[]) =>
      new Map((await rowsOf<T>(sql, [...new Set(ids.filter(Boolean))], ...params)).map((row) => [row.id, row]));
    const linked = new Set((await rowsOf<{ id: string }>(`SELECT x.interface_binding_id AS id FROM interface_connection_links x
      WHERE x.tenant_id = $1 AND x.connection_id = $2`, connectionId)).map((row) => row.id));
    const bindings = (await rowsOf<{ id: string; interface_id: string; interface_leg_id: string; interface_instance_id: string; environment: string;
      status: string; source_instance_id: string; target_instance_id: string; hit: boolean }>(`SELECT b.id, b.interface_id, b.interface_leg_id,
        b.interface_instance_id, b.environment, b.status, b.source_instance_id::text AS source_instance_id,
        b.target_instance_id::text AS target_instance_id, b.environment ILIKE $2 AS hit
       FROM interface_bindings b WHERE b.tenant_id = $1`, pattern)).filter((b) => !linked.has(b.id));
    const legs = await byId<{ id: string; leg_type: string; order_index: number; integration_pattern: string | null; hit: boolean }>(
      `SELECT l.id, l.leg_type, l.order_index, l.integration_pattern, l.leg_type ILIKE $3 AS hit
         FROM interface_legs l WHERE l.tenant_id = $1 AND l.id = ANY($2::uuid[])`, bindings.map((b) => b.interface_leg_id), pattern);
    const interfaces = await byId<{ id: string; interface_reference: string; interface_code: string; name: string; hit: boolean }>(
      `SELECT i.id, i.interface_reference, i.interface_id AS interface_code, i.name,
              (i.name ILIKE $3 OR i.interface_reference ILIKE $3 OR i.interface_id ILIKE $3) AS hit
         FROM interfaces i WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, bindings.map((b) => b.interface_id), pattern);
    // The deployments of the applications, and the usages of the jobs, that hold the text.
    const ids = async (sql: string, param: unknown) => (await rowsOf<{ id: string }>(sql, param)).map((row) => row.id);
    const deployments = new Set(pattern ? await ids('SELECT d.id FROM app_instances d WHERE d.tenant_id = $1 AND d.application_id = ANY($2::uuid[])',
      await ids('SELECT a.id FROM applications a WHERE a.tenant_id = $1 AND (a.name ILIKE $2 OR a.sequential_id ILIKE $2)', pattern)) : []);
    const usages = new Set(pattern ? await ids('SELECT c.binding_id AS id FROM interface_binding_jobs c WHERE c.tenant_id = $1 AND c.job_id = ANY($2::uuid[])',
      await ids('SELECT j.id FROM interface_jobs j WHERE j.tenant_id = $1 AND (j.source_addresses ILIKE $2 OR j.target_addresses ILIKE $2)', pattern)) : []);
    const kept = bindings.flatMap((b) => {
      const [leg, intf] = [legs.get(b.interface_leg_id), interfaces.get(b.interface_id)];
      if (!leg || !intf) return [];
      return !pattern || b.hit || leg.hit || intf.hit || usages.has(b.id) || deployments.has(b.source_instance_id) || deployments.has(b.target_instance_id)
        ? [{ b, leg, intf }] : [];
    });
    const order = await databaseOrder(mg, [['text', kept.map(({ intf }) => intf.name)], ['text', kept.map(({ b }) => b.environment)],
      ['int', kept.map(({ leg }) => leg.order_index)], ['uuid', kept.map(({ b }) => b.id)]]);
    const page = order.slice(0, limit).map((at) => kept[at]);
    const instances = await byId<{ id: string; name: string | null }>('SELECT p.id, p.name FROM interface_instances p WHERE p.tenant_id = $1 AND p.id = ANY($2::uuid[])',
      page.map(({ b }) => b.interface_instance_id));
    const jobs = await readFlowJobs(mg, tenant, page.map(({ b }) => b.id), 'binding_id');
    const rows = page.map(({ b, leg, intf }): OptionRow => {
      const { integration_pattern, ...addresses } = flowDetails(jobs.get(b.id) ?? [], leg);
      return {
        binding_id: b.id, interface_id: intf.id, interface_reference: intf.interface_reference, interface_code: intf.interface_code,
        interface_name: intf.name, environment: b.environment, leg_type: leg.leg_type, ...addresses, pattern: integration_pattern,
        binding_status: b.status, source_instance_id: b.source_instance_id, target_instance_id: b.target_instance_id,
        interface_instance_id: b.interface_instance_id, interface_instance_name: instances.get(b.interface_instance_id)?.name ?? null,
      };
    });

    const designations = await readDeploymentDesignations(mg, tenant, rows.flatMap((r) => [r.source_instance_id, r.target_instance_id]));
    if (applications === null) return { items: rows.map((r) => linkOption(r, designations)) };
    const named = await withApplicationNames(mg, tenant, designations);
    const result: TargetLinkOptions = {
      items: rows.map((r) => ({
        ...linkOption(r, named), interface_instance_id: r.interface_instance_id, interface_instance_name: r.interface_instance_name,
      })),
      withheld: null,
    };
    return result;
  }

  /**
   * Create N interface-binding ↔ connection links in one shot (idempotent: skips already-linked), with the
   * history and the risk mode of a link created one by one.
   */
  async bulkLinkInterfaceBindings(
    connectionId: string,
    tenantId: string,
    bindingIds: string[],
    userId: string | null,
    opts?: ServiceOpts,
  ): Promise<{ linked: number; skipped: number }> {
    const tenant = this.ensureTenantId(tenantId);
    const mg = opts?.manager ?? this.connRepo.manager;
    const cleanIds = Array.from(new Set((bindingIds || []).map((id) => String(id || '').trim().toLowerCase()).filter(Boolean)));
    const verify = await lockLinkPaths(mg, tenant, cleanIds);
    // A PATCH locks the bindings of the same interface in id order. Take the keys
    // in that order before touching the connection, regardless of selection order.
    const bindings: { id: string }[] = cleanIds.length ? await mg.query(
      `SELECT id FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR KEY SHARE`,
      [tenant, cleanIds],
    ) : [];
    if (bindings.length !== cleanIds.length) throw new NotFoundException('Binding not found');
    // The connection after the bindings, for update, as a link created one by one takes it.
    const [connection] = await mg.query(
      'SELECT id FROM connections WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenant, connectionId],
    );
    if (!connection) throw new NotFoundException('Connection not found');
    if (!bindings.length) return { linked: 0, skipped: 0 };

    const added: { id: string }[] = await mg.query(
      `INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id)
       SELECT $1, id, $2 FROM unnest($3::uuid[]) AS b(id) ORDER BY id
       ON CONFLICT (tenant_id, interface_binding_id, connection_id) DO NOTHING
       RETURNING id`,
      [tenant, connectionId, cleanIds],
    );
    if (added.length) await verify();
    const created = added.length ? await readConnectionLinks(mg, tenant, { ids: added.map((link) => link.id) }) : [];
    await writeConnectionLinkEffects(mg, tenant, { created }, userId);
    return { linked: added.length, skipped: cleanIds.length - added.length };
  }

  /** Map data for the connections visualization; with a usage reader, the counts of their derived risk too. */
  map(tenantId: string, query: any, opts: ConnectionTargetOptions): Promise<TargetConnectionMap>;
  map(tenantId: string, query: any, opts?: ConnectionHistoricalOptions): Promise<HistoricalConnectionMap>;
  map(tenantId: string, query: any, opts?: ConnectionReadOptions): Promise<HistoricalConnectionMap | TargetConnectionMap>;
  async map(tenantId: string, query: any, opts?: ConnectionReadOptions): Promise<HistoricalConnectionMap | TargetConnectionMap> {
    const applications = await this.interfaceReadAccess(opts?.manager ?? this.connRepo.manager, tenantId, opts);
    const { map, risks } = await this.historicalMap(tenantId, query, opts);
    if (applications === null) return map;
    const connections = map.connections as Array<HistoricalConnectionMap['connections'][number]>;
    return { ...map, connections: connections.map((c) => ({ ...c, ...derivedRiskCounts(risks.get(c.id), applications) })) } as TargetConnectionMap;
  }

  private async historicalMap(tenantId: string, query: any, opts?: ServiceOpts) {
    const tenant = this.ensureTenantId(tenantId);
    const mg = opts?.manager ?? this.connRepo.manager;
    // Prod when nothing is asked for, `all` for every environment, as on the interface map.
    const asked = String(query?.environment ?? '').trim().toLowerCase();
    const environment = asked === 'all' ? null : this.normalizeEnvironment(asked);
    const settings = await this.itOpsSettings.getSettings(tenant, { manager: mg });
    const allowedLifecycles = (settings.lifecycleStates || []).map((item) => item.code);
    const lifecycles = this.normalizeLifecycleFilters(query?.lifecycles, allowedLifecycles);
    const TIER_PRIORITY: Record<string, number> = { top: 0, upper: 1, center: 2, lower: 3, bottom: 4 };
    const roleTierMap = new Map<string, string>(
      (settings.serverRoles || []).map((r: any) => [
        String(r.code || '').trim().toLowerCase(),
        String(r.graph_tier || 'center').trim().toLowerCase() || 'center',
      ]),
    );
    const entityTierMap = new Map<string, string>(
      (settings.entities || []).map((e: any) => [
        String(e.code || '').trim().toLowerCase(),
        String(e.graph_tier || 'top').trim().toLowerCase() || 'top',
      ]),
    );

    const rows: Array<any> = await mg.query(
      `SELECT
         c.*,
         ARRAY_REMOVE(ARRAY_AGG(DISTINCT cp.connection_type_code), NULL) AS protocol_codes,
         COALESCE(
           (SELECT JSONB_OBJECT_AGG(cp2.connection_type_code, cp2.port_override)
            FROM connection_protocols cp2
            WHERE cp2.tenant_id = c.tenant_id AND cp2.connection_id = c.id AND cp2.port_override IS NOT NULL),
           '{}'::jsonb
         ) AS protocol_port_overrides,
         ARRAY_REMOVE(ARRAY_AGG(DISTINCT cs.asset_id), NULL) AS asset_ids
       FROM connections c
       LEFT JOIN connection_protocols cp ON cp.connection_id = c.id AND cp.tenant_id = c.tenant_id
       LEFT JOIN connection_servers cs ON cs.connection_id = c.id AND cs.tenant_id = c.tenant_id
       WHERE c.tenant_id = $1
         AND c.lifecycle = ANY($2::text[])
         -- One end in the environment is enough. Ends without one (entities) leave it to the equipment
         -- crossed, and a connection that names no asset belongs to every environment.
         AND ($3::text IS NULL OR COALESCE(
           (SELECT bool_or(a.environment = $3) FROM assets a
             WHERE a.tenant_id = c.tenant_id AND a.id IN (
               SELECT unnest(ARRAY[c.source_asset_id, c.destination_asset_id]) WHERE c.topology = 'server_to_server'
               UNION ALL
               SELECT cs2.asset_id FROM connection_servers cs2
                WHERE cs2.tenant_id = c.tenant_id AND cs2.connection_id = c.id AND c.topology = 'multi_server')),
           (SELECT bool_or(a.environment = $3) FROM connection_legs cl
             JOIN assets a ON a.id = cl.equipment_asset_id AND a.tenant_id = cl.tenant_id
             WHERE cl.tenant_id = c.tenant_id AND cl.connection_id = c.id),
           TRUE))
       GROUP BY c.id`,
      [tenant, lifecycles, environment],
    );

    if (!rows || rows.length === 0) {
      return { map: { environment: environment ?? 'all', lifecycles, nodes: [], connections: [] }, risks: new Map<string, ConnectionEffectiveRisk>() };
    }

    const connectionIds = rows.map((r) => r.id as string);
    const legRows: Array<any> =
      connectionIds.length > 0
        ? await mg.query(
            `SELECT *
             FROM connection_legs
             WHERE connection_id = ANY($1::uuid[])
               AND tenant_id = $2
             ORDER BY order_index ASC, created_at ASC`,
            [connectionIds, tenant],
          )
        : [];

    const legsByConnection = new Map<string, any[]>();
    for (const leg of legRows) {
      const list = legsByConnection.get(leg.connection_id) || [];
      list.push(leg);
      legsByConnection.set(leg.connection_id, list);
    }

    const protocolLabelMap = new Map(
      (settings.connectionTypes || []).map((ct: any) => [
        String(ct.code || '').trim().toLowerCase(),
        String(ct.label || ct.code),
      ]),
    );
    const entityLabelMap = new Map(
      (settings.entities || []).map((e: any) => [String(e.code || '').trim().toLowerCase(), e.label || e.code]),
    );
    const hostingTypeCategoryMap = new Map(
      (settings.hostingTypes || []).map((ht: any) => [
        String(ht.code || '').trim().toLowerCase(),
        (ht.category === 'cloud' || ht.category === 'on_prem') ? ht.category : undefined,
      ]),
    );
    const cloudProviders = new Set(['aws', 'azure', 'gcp']);

    const assetIds = new Set<string>();
    const entityCodes = new Set<string>();

    for (const row of rows) {
      if (row.source_asset_id) assetIds.add(row.source_asset_id);
      if (row.destination_asset_id) assetIds.add(row.destination_asset_id);
      if (Array.isArray(row.asset_ids)) {
        for (const aid of row.asset_ids) {
          if (aid) assetIds.add(aid);
        }
      }
      if (row.source_entity_code) entityCodes.add(String(row.source_entity_code).trim().toLowerCase());
      if (row.destination_entity_code) entityCodes.add(String(row.destination_entity_code).trim().toLowerCase());
    }
    for (const leg of legRows) {
      if (leg.equipment_asset_id) assetIds.add(leg.equipment_asset_id);
      if (leg.equipment_entity_code) entityCodes.add(String(leg.equipment_entity_code).trim().toLowerCase());
    }

    const namedIds = new Set(assetIds);
    const assetRows: Array<{
      id: string;
      name: string;
      environment: string;
      location_id: string | null;
      provider: string;
      is_cluster: boolean;
    }> =
      assetIds.size > 0
        ? await mg.query(
            `SELECT id, name, environment, location_id, provider, is_cluster
             FROM assets
             WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
            [tenant, Array.from(assetIds)],
          )
        : [];

    // A cluster draws the members in service it carries, even when no connection names them.
    const clusterIds = assetRows.filter((row) => !!row.is_cluster).map((row) => row.id);
    const membersByCluster = await inheritingMembersOf(mg, tenant, clusterIds);
    const memberIds = Array.from(
      new Set(
        Array.from(membersByCluster.values())
          .flat()
          .map((member) => member.id)
          .filter((id) => !assetIds.has(id)),
      ),
    );
    if (memberIds.length > 0) {
      const memberRows: Array<{
        id: string;
        name: string;
        environment: string;
        location_id: string | null;
        provider: string;
        is_cluster: boolean;
      }> = await mg.query(
        `SELECT id, name, environment, location_id, provider, is_cluster
         FROM assets
         WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
        [tenant, memberIds],
      );
      for (const row of memberRows) {
        if (assetIds.has(row.id)) continue;
        assetRows.push(row);
        assetIds.add(row.id);
      }
    }

    const locationIds = Array.from(
      new Set(assetRows.map((a) => a.location_id).filter((v): v is string => !!v)),
    );
    const locationMap: Map<string, { id: string; hosting_type: string | null; provider: string | null }> = new Map();
    if (locationIds.length > 0) {
      const locRows: Array<{ id: string; hosting_type: string | null; provider: string | null }> = await mg.query(
        `SELECT id, hosting_type, provider FROM locations WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
        [tenant, locationIds],
      );
      locRows.forEach((loc) => locationMap.set(loc.id, loc));
    }

    const deriveHostingCategory = (asset: { location_id: string | null; provider: string | null }): 'on_prem' | 'cloud' | null => {
      if (asset.location_id) {
        const loc = locationMap.get(asset.location_id);
        const hostingType = String(loc?.hosting_type || '').trim().toLowerCase();
        const cat = hostingTypeCategoryMap.get(hostingType);
        if (cat === 'cloud' || cat === 'on_prem') return cat;
      }
      const provider = String(asset.provider || '').trim().toLowerCase();
      if (cloudProviders.has(provider)) return 'cloud';
      if (provider) return 'on_prem';
      return null;
    };

    // Fetch cluster memberships for assets in this graph
    const clusterMemberRows: Array<{ cluster_id: string; asset_id: string }> =
      assetIds.size > 0
        ? await mg.query(
            `SELECT cluster_id, asset_id
             FROM asset_cluster_members
             WHERE tenant_id = $1
               AND (cluster_id = ANY($2::uuid[]) OR asset_id = ANY($2::uuid[]))`,
            [tenant, Array.from(assetIds)],
          )
        : [];

    const assetRoleRows: Array<{ asset_id: string; role: string }> =
      assetIds.size > 0
        ? await mg.query(
            // Effective (`effectiveAssignmentsSql`): a member takes the roles of its clusters.
            `SELECT DISTINCT aaa.asset_id, aaa.role
             FROM (${effectiveAssignmentsSql({ tenant: '$1', assets: '$2' })}) aaa
             JOIN app_instances ai ON ai.id = aaa.app_instance_id AND ai.tenant_id = aaa.tenant_id
             WHERE $3::text IS NULL OR ai.environment = $3`,
            [tenant, Array.from(assetIds), environment],
          )
        : [];

    const assetTierMap = new Map<string, string>();
    for (const row of assetRoleRows) {
      const roleCode = String(row.role || '').trim().toLowerCase();
      const tier = roleTierMap.get(roleCode) || 'center';
      const existing = assetTierMap.get(row.asset_id);
      if (!existing || (TIER_PRIORITY[tier] ?? 2) < (TIER_PRIORITY[existing] ?? 2)) {
        assetTierMap.set(row.asset_id, tier);
      }
    }

    // Build a map of cluster_id -> member asset IDs
    const clusterMembersMap = new Map<string, string[]>();
    for (const row of clusterMemberRows) {
      const members = clusterMembersMap.get(row.cluster_id) || [];
      members.push(row.asset_id);
      clusterMembersMap.set(row.cluster_id, members);
    }

    // A cluster's own roles give its tier; without any, the highest tier of its members.
    for (const [clusterId, memberIds] of clusterMembersMap) {
      if (assetTierMap.has(clusterId)) continue;
      let bestTier = 'center';
      for (const memberId of memberIds) {
        const memberTier = assetTierMap.get(memberId);
        if (memberTier && (TIER_PRIORITY[memberTier] ?? 2) < (TIER_PRIORITY[bestTier] ?? 2)) {
          bestTier = memberTier;
        }
      }
      assetTierMap.set(clusterId, bestTier);
    }

    const assetNodes = assetRows.map((row) => ({
      id: row.id,
      name: row.name,
      kind: row.is_cluster ? ('cluster' as const) : ('server' as const),
      is_cluster: !!row.is_cluster,
      environment: row.environment || null,
      hosting_category: deriveHostingCategory(row),
      graph_tier: assetTierMap.get(row.id) || null,
      member_server_ids: row.is_cluster
        ? (membersByCluster.get(row.id) || []).map((member) => member.id)
        : undefined,
      implicit_member: !namedIds.has(row.id),
    }));

    // Build flat array of cluster memberships for frontend graph force, from the members in
    // service of each drawn cluster (a retired cluster passes no member).
    const clusterMemberships = Array.from(membersByCluster.entries()).flatMap(([clusterId, members]) =>
      members.map((member) => ({ cluster_id: clusterId, server_id: member.id })),
    );

    const entityNodes = Array.from(entityCodes).map((code) => ({
      id: `entity:${code}`,
      name: entityLabelMap.get(code) || code,
      kind: 'entity' as const,
      environment: null,
      hosting_category: null,
      graph_tier: entityTierMap.get(code) || 'top',
    }));

    const effectiveRiskMap = await this.readConnectionRisks(tenant, connectionIds, mg);

    const connections = rows.map((row) => {
      const protocol_codes: string[] = Array.isArray(row.protocol_codes)
        ? (row.protocol_codes as any[]).map((c) => String(c || '').trim().toLowerCase()).filter(Boolean)
        : [];
      const protocol_labels = protocol_codes.map((c) => protocolLabelMap.get(c) || c);
      const protocol_port_overrides: Record<string, string> =
        row.protocol_port_overrides && typeof row.protocol_port_overrides === 'object'
          ? Object.fromEntries(
              Object.entries(row.protocol_port_overrides as Record<string, any>)
                .filter(([, v]) => v != null && String(v).trim().length > 0)
                .map(([k, v]) => [String(k).trim().toLowerCase(), String(v).trim()]),
            )
          : {};
      const asset_ids_arr: string[] = Array.isArray(row.asset_ids)
        ? Array.from(new Set((row.asset_ids as any[]).map((aid) => String(aid || '')).filter(Boolean)))
        : [];
      const effective = effectiveRiskMap.get(row.id as string);
      const legDtos =
        legsByConnection.get(row.id as string)?.map((leg: any) => ({
          id: leg.id,
          order_index: Number(leg.order_index),
          function_code: leg.function_code,
          equipment_asset_id: leg.equipment_asset_id,
          equipment_entity_code: leg.equipment_entity_code,
          protocol_codes: Array.isArray(leg.protocol_codes)
            ? (leg.protocol_codes as any[]).map((c) => String(c || '').trim().toLowerCase()).filter(Boolean)
            : [],
          protocol_labels: Array.isArray(leg.protocol_codes)
            ? (leg.protocol_codes as any[]).map((c) => {
                const norm = String(c || '').trim().toLowerCase();
                return protocolLabelMap.get(norm) || norm;
              })
            : [],
          port_override: leg.port_override,
          notes: leg.notes,
        })) || [];
      return {
        id: row.id,
        connection_reference: row.connection_reference,
        name: row.name,
        topology: row.topology as Topology,
        lifecycle: row.lifecycle,
        criticality: effective ? effective.effective_criticality : row.criticality,
        data_class: effective ? effective.effective_data_class : row.data_class,
        contains_pii: effective?.effective_contains_pii ?? !!row.contains_pii,
        classification_incomplete: effective?.classification_incomplete ?? false,
        description: row.description,
        protocol_codes,
        protocol_labels,
        protocol_port_overrides,
        source_asset_id: row.source_asset_id,
        source_entity_code: row.source_entity_code,
        destination_asset_id: row.destination_asset_id,
        destination_entity_code: row.destination_entity_code,
        // Backwards compatibility aliases
        source_server_id: row.source_asset_id,
        destination_server_id: row.destination_asset_id,
        server_ids: asset_ids_arr,
        legs: legDtos,
      };
    });

    return {
      map: { environment: environment ?? 'all', lifecycles, nodes: [...assetNodes, ...entityNodes], connections, clusterMemberships },
      risks: effectiveRiskMap,
    };
  }
}

/** The target projection's list items: the derived counts, `linked_interface_count` following them. */
function withListCounts(items: ListItem[], risks: Map<string, ConnectionEffectiveRisk>, applications: boolean | null) {
  if (applications === null) return items;
  return items.map((item): TargetConnectionListItem => {
    const counts = derivedRiskCounts(risks.get(item.id), applications);
    return { ...item, linked_interface_count: counts.derived_interface_count, ...counts };
  });
}
