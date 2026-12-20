import { EntityManager } from 'typeorm';

/**
 * Where each IT Ops catalog value is referenced on business records. Used by the usage endpoint and by
 * the PATCH guard, which share the same counts: one count per record type, deduplicated by the record
 * identifier (a connection cited by two columns or two legs counts once), always filtered by tenant.
 * The restore of the default lists reads, per list, the set of codes in use (`usedCatalogCodes`): one
 * query per source, whatever the number of values, holding the codes `countCatalogUsage` counts.
 */

export type UsageRecordType = 'applications' | 'assets' | 'interfaces' | 'connections' | 'app_instances' | 'interface_bindings' | 'locations' | 'incidents' | 'server_assignments' | 'subnets' | 'technologies' | 'netbox_role_matches';

/** A predicate on `t` (the record table) or on a table joined to it; `$1` = tenant id, `$2` = the value. */
type UsagePredicate =
  | { kind: 'scalar'; table: string; column: string; recordId?: string; condition?: string }
  | { kind: 'array'; table: string; column: string; recordId?: string }
  | { kind: 'jsonb_type' }
  | { kind: 'jsonb_subnet' }
  /** A value of the Netbox role matches (`metadata_json.role_map`: Netbox role -> asset type) of `t`. */
  | { kind: 'netbox_role_map' };

export type UsageSource = {
  record: UsageRecordType;
  /** Head table whose ids are counted. */
  table: string;
  predicates: UsagePredicate[];
  /** Filterable field on the list page, when a deep link exists. */
  listPath?: { page: string; field: string; extra?: string };
};

export type CatalogUsageItem = { record: UsageRecordType; count: number; listPath?: string };

const applications = (column: string, field = column): UsageSource => ({ record: 'applications', table: 'applications', predicates: [{ kind: 'scalar', table: 'applications', column }], listPath: { page: '/it/applications', field, extra: '&appScope=all' } });
const assets = (column: string, filterable = true): UsageSource => ({ record: 'assets', table: 'assets', predicates: [{ kind: 'scalar', table: 'assets', column }], ...(filterable ? { listPath: { page: '/it/assets', field: column } } : {}) });
const technologies = (column: string): UsageSource => ({ record: 'technologies', table: 'technologies', predicates: [{ kind: 'scalar', table: 'technologies', column }] });
const interfaces = (column: string): UsageSource => ({ record: 'interfaces', table: 'interfaces', predicates: [{ kind: 'scalar', table: 'interfaces', column }] });
const connections = (...columns: string[]): UsageSource => ({ record: 'connections', table: 'connections', predicates: columns.map((column) => ({ kind: 'scalar', table: 'connections', column })) });
const connectionLegs = (column: string, kind: 'scalar' | 'array' = 'scalar'): UsageSource => ({ record: 'connections', table: 'connections', predicates: [{ kind, table: 'connection_legs', column, recordId: 'connection_id' }] });
const interfaceLegs = (column: string): UsageSource => ({ record: 'interfaces', table: 'interfaces', predicates: [{ kind: 'scalar', table: 'interface_legs', column, recordId: 'interface_id' }] });
const sharedLegs = (column: string): UsageSource => ({ record: 'interfaces', table: 'interface_shared_legs', predicates: [{ kind: 'scalar', table: 'interface_shared_legs', column }] });
const sharedConfigs = (column: string): UsageSource => ({ record: 'interface_bindings', table: 'interface_shared_configs', predicates: [{ kind: 'scalar', table: 'interface_shared_configs', column }] });

export const CATALOG_USAGE: Record<string, UsageSource[]> = {
  applicationCategories: [applications('category')],
  lifecycleStates: [
    applications('lifecycle'), assets('status'), technologies('lifecycle'),
    // A retained lifecycle on a path still protects the value. Count its interface just once.
    { ...interfaces('lifecycle'), predicates: [
      { kind: 'scalar', table: 'interfaces', column: 'lifecycle' },
      { kind: 'scalar', table: 'interface_instances', column: 'lifecycle', recordId: 'interface_id' },
    ] },
    connections('lifecycle'),
    { record: 'app_instances', table: 'app_instances', predicates: [{ kind: 'scalar', table: 'app_instances', column: 'lifecycle' }] },
    { record: 'interface_bindings', table: 'interface_bindings', predicates: [{ kind: 'scalar', table: 'interface_bindings', column: 'status' }] },
    // Keep a legacy default protected if no usage already counts that code.
    { record: 'interface_bindings', table: 'interface_shared_configs', predicates: [
      { kind: 'scalar', table: 'interface_shared_configs', column: 'status',
        condition: 'NOT EXISTS (SELECT 1 FROM interface_bindings b WHERE b.tenant_id = t.tenant_id AND b.shared_config_id = t.id AND b.status = t.status)' },
    ] },
  ],
  dataClasses: [applications('data_class'), interfaces('data_class'), connections('data_class')],
  businessCriticalityLevels: [applications('criticality'), interfaces('criticality'), connections('criticality')],
  cyberCriticalityLevels: [applications('cyber_criticality'), technologies('cyber_criticality')],
  recoveryWaves: [applications('recovery_wave'), technologies('recovery_wave')],
  accessMethods: [{ record: 'applications', table: 'applications', predicates: [{ kind: 'array', table: 'applications', column: 'access_methods' }] }],
  // An asset type a Netbox role match names stays in use: once gone, the synchronisation would skip those objects.
  serverKinds: [assets('kind'), { record: 'netbox_role_matches', table: 'ai_adapter_configs', predicates: [{ kind: 'netbox_role_map' }] }],
  serverProviders: [assets('provider'), { record: 'locations', table: 'locations', predicates: [{ kind: 'scalar', table: 'locations', column: 'provider' }] }],
  hostingTypes: [{ record: 'locations', table: 'locations', predicates: [{ kind: 'scalar', table: 'locations', column: 'hosting_type' }] }, technologies('hosting_type')],
  serverRoles: [{ record: 'server_assignments', table: 'app_asset_assignments', predicates: [{ kind: 'scalar', table: 'app_asset_assignments', column: 'role' }] }],
  entities: [{ record: 'connections', table: 'connections', predicates: [{ kind: 'scalar', table: 'connections', column: 'source_entity_code' }, { kind: 'scalar', table: 'connections', column: 'destination_entity_code' }, { kind: 'scalar', table: 'connection_legs', column: 'equipment_entity_code', recordId: 'connection_id' }] }],
  domains: [assets('domain', false)],
  ipAddressTypes: [{ record: 'assets', table: 'assets', predicates: [{ kind: 'jsonb_type' }] }],
  subnets: [{ record: 'assets', table: 'assets', predicates: [{ kind: 'jsonb_subnet' }] }],
  connectionTypes: [{ record: 'connections', table: 'connections', predicates: [{ kind: 'scalar', table: 'connection_protocols', column: 'connection_type_code', recordId: 'connection_id' }, { kind: 'array', table: 'connection_legs', column: 'protocol_codes', recordId: 'connection_id' }] }],
  pathHopFunctions: [connectionLegs('function_code')],
  interfaceDataCategories: [interfaces('data_category')],
  interfaceTriggerTypes: [interfaceLegs('trigger_type'), sharedLegs('trigger_type')],
  interfacePatterns: [interfaceLegs('integration_pattern'), sharedLegs('integration_pattern')],
  interfaceFormats: [interfaceLegs('data_format'), sharedLegs('data_format'),
    { record: 'interface_bindings', table: 'interface_bindings', predicates: [{ kind: 'scalar', table: 'interface_bindings', column: 'produced_format' }] },
    sharedConfigs('produced_format')],
  interfaceAuthModes: [{ record: 'interface_bindings', table: 'interface_bindings', predicates: [{ kind: 'scalar', table: 'interface_bindings', column: 'authentication_mode' }] }, sharedConfigs('authentication_mode')],
  incidentCategories: [{ record: 'incidents', table: 'incidents', predicates: [{ kind: 'scalar', table: 'incidents', column: 'category' }], listPath: { page: '/it/incidents', field: 'category' } }],
  networkSegments: [{ record: 'subnets', table: 'settings', predicates: [] }],
  technologyFamilies: [technologies('family')],
  adminZones: [technologies('admin_zone'), assets('admin_zone')],
  interfaceProtocols: [],
};

export type UsageKey = { code: string } | { location_id: string; cidr: string };

/** An address list stored as something other than an array names nothing (and never breaks a count). */
const IP_ARRAY = `jsonb_typeof(t.ip_addresses) = 'array'`;

/** The Netbox connection of `t`, and its role matches as an object whatever is stored. */
const NETBOX_ROW = `t.provider_kind = 'inventory' AND t.provider_key = 'netbox'`;
const ROLE_MAP = `CASE WHEN jsonb_typeof(t.metadata_json->'role_map') = 'object' THEN t.metadata_json->'role_map' ELSE '{}'::jsonb END`;

/** The key of a subnet in the set of used subnets: its site and its CIDR. */
export function subnetUsageKey(subnet: { location_id: string; cidr: string }): string {
  return `${subnet.location_id}:${subnet.cidr}`;
}

function predicateSql(predicate: UsagePredicate, head: string): string {
  switch (predicate.kind) {
    case 'scalar':
      return predicate.table === head
        ? `t.${predicate.column} = $2${predicate.condition ? ' AND ' + predicate.condition : ''}`
        : `EXISTS (SELECT 1 FROM ${predicate.table} r WHERE r.tenant_id = $1 AND r.${predicate.recordId} = t.id AND r.${predicate.column} = $2)`;
    case 'array':
      return predicate.table === head
        ? `$2 = ANY(t.${predicate.column})`
        : `EXISTS (SELECT 1 FROM ${predicate.table} r WHERE r.tenant_id = $1 AND r.${predicate.recordId} = t.id AND $2 = ANY(r.${predicate.column}))`;
    case 'jsonb_type':
      return `${IP_ARRAY} AND EXISTS (SELECT 1 FROM jsonb_array_elements(t.ip_addresses) e WHERE e->>'type' = $2)`;
    case 'jsonb_subnet':
      return `t.location_id = $3 AND ${IP_ARRAY} AND EXISTS (SELECT 1 FROM jsonb_array_elements(t.ip_addresses) e WHERE e->>'subnet_cidr' = $2)`;
    case 'netbox_role_map':
      return `${NETBOX_ROW} AND EXISTS (SELECT 1 FROM jsonb_each_text(${ROLE_MAP}) m WHERE m.value = $2)`;
  }
}

export function usageSql(source: UsageSource): string {
  const where = source.predicates.map((predicate) => `(${predicateSql(predicate, source.table)})`).join(' OR ');
  return `SELECT COUNT(DISTINCT t.id)::int AS count FROM ${source.table} t WHERE t.tenant_id = $1 AND (${where})`;
}

/**
 * The codes (site and CIDR for the subnets) that the predicates of `source` find on the records of
 * tenant `$1`: one statement, every table read filtered by tenant, a joined row counted only with its
 * head record, as `usageSql` does.
 */
export function usedCodesSql(source: UsageSource): string {
  const join = (predicate: { table: string; recordId?: string }) => `FROM ${predicate.table} r JOIN ${source.table} t ON t.id = r.${predicate.recordId} AND t.tenant_id = $1 WHERE r.tenant_id = $1`;
  const parts = source.predicates.map((predicate) => {
    switch (predicate.kind) {
      case 'scalar':
        return predicate.table === source.table
          ? `SELECT t.${predicate.column} AS code FROM ${source.table} t WHERE t.tenant_id = $1${predicate.condition ? ' AND ' + predicate.condition : ''}`
          : `SELECT r.${predicate.column} AS code ${join(predicate)}`;
      case 'array':
        return predicate.table === source.table
          ? `SELECT unnest(t.${predicate.column}) AS code FROM ${source.table} t WHERE t.tenant_id = $1`
          : `SELECT unnest(r.${predicate.column}) AS code ${join(predicate)}`;
      case 'jsonb_type':
        return `SELECT e->>'type' AS code FROM ${source.table} t CROSS JOIN LATERAL jsonb_array_elements(t.ip_addresses) e WHERE t.tenant_id = $1 AND ${IP_ARRAY}`;
      case 'jsonb_subnet':
        return `SELECT t.location_id::text || ':' || (e->>'subnet_cidr') AS code FROM ${source.table} t CROSS JOIN LATERAL jsonb_array_elements(t.ip_addresses) e WHERE t.tenant_id = $1 AND ${IP_ARRAY}`;
      case 'netbox_role_map':
        return `SELECT m.value AS code FROM ${source.table} t CROSS JOIN LATERAL jsonb_each_text(${ROLE_MAP}) m WHERE t.tenant_id = $1 AND ${NETBOX_ROW}`;
    }
  });
  return `SELECT DISTINCT u.code FROM (${parts.join(' UNION ALL ')}) u WHERE u.code IS NOT NULL`;
}

/**
 * Every code of `list` that a record of `tenantId` references: a code is in the set exactly when
 * `countCatalogUsage` counts it. Subnets are keyed by `subnetUsageKey`; the network zones are the
 * zones of `settingsSubnets`.
 */
export async function usedCatalogCodes(manager: EntityManager, tenantId: string, list: string, settingsSubnets?: Array<{ network_zone?: string }>): Promise<Set<string>> {
  const used = new Set<string>();
  for (const source of CATALOG_USAGE[list] ?? []) {
    if (source.table === 'settings') {
      for (const subnet of settingsSubnets ?? []) if (subnet.network_zone) used.add(subnet.network_zone);
      continue;
    }
    const subnets = source.predicates.some((predicate) => predicate.kind === 'jsonb_subnet');
    if (subnets !== (list === 'subnets')) continue;
    const rows: Array<{ code: string }> = await manager.query(usedCodesSql(source), [tenantId]);
    for (const row of rows) used.add(String(row.code));
  }
  return used;
}

export function usageListPath(source: UsageSource, code: string): string | undefined {
  if (!source.listPath) return undefined;
  const filters = encodeURIComponent(JSON.stringify({ [source.listPath.field]: { filterType: 'set', values: [code] } }));
  return `${source.listPath.page}?filters=${filters}${source.listPath.extra ?? ''}`;
}

/** Counts, per record type, the records of `tenantId` referencing one catalog value. */
export async function countCatalogUsage(manager: EntityManager, tenantId: string, list: string, key: UsageKey, settingsSubnets?: Array<{ network_zone?: string }>): Promise<CatalogUsageItem[]> {
  const sources = CATALOG_USAGE[list];
  if (!sources) return [];
  const items: CatalogUsageItem[] = [];
  for (const source of sources) {
    let count = 0;
    if (source.table === 'settings') {
      count = 'code' in key ? (settingsSubnets ?? []).filter((subnet) => subnet.network_zone === key.code).length : 0;
    } else if ('cidr' in key) {
      if (!source.predicates.some((predicate) => predicate.kind === 'jsonb_subnet')) continue;
      const rows = await manager.query(usageSql(source), [tenantId, key.cidr, key.location_id]);
      count = Number(rows[0]?.count ?? 0);
    } else {
      if (source.predicates.some((predicate) => predicate.kind === 'jsonb_subnet')) continue;
      const rows = await manager.query(usageSql(source), [tenantId, key.code]);
      count = Number(rows[0]?.count ?? 0);
    }
    if (count > 0) {
      const item = items.find((entry) => entry.record === source.record);
      if (item) item.count += count;
      else items.push({ record: source.record, count, listPath: 'code' in key ? usageListPath(source, key.code) : undefined });
    }
  }
  return items;
}
