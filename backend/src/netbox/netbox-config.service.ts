import { BadRequestException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { validate as isUuid } from 'uuid';
import { AiSecretCipherService } from '../ai/ai-secret-cipher.service';
import { AiAdapterConfig } from '../ai/control-plane/providers/adapter-config.entity';
import { parseCredentialRef } from '../ai/control-plane/providers/adapter-config.service';
import {
  clearAdapterConnectionTest,
  readLastConnectionTest,
  recordAdapterConnectionTest,
  type StoredConnectionTest,
} from '../ai/control-plane/providers/adapter-connection-test';
import { ProviderCredentialRef } from '../ai/control-plane/providers/provider.types';
import { ENVIRONMENTS } from '../assets/services/assets-base.service';
import { writeAuditLog } from '../audit/audit.service';
import { sameSecretDestination } from '../common/secret-destination';
import { assertPublicHttpUrl } from '../common/ssrf-guard';
import { textOrNull } from '../common/text-or-null';
import {
  NETBOX_MAX_TIMEOUT_SECONDS,
  NETBOX_MIN_TIMEOUT_SECONDS,
  clampNetboxTimeoutSeconds,
  normalizeNetboxBaseUrl,
} from './netbox.client';
import { NETBOX_LEGACY_VM_ROLE_SLUG, NETBOX_VIRTUAL_MACHINES_SLUG } from './netbox-mapper';
import { NetboxNotice, netboxNoticeFromStore } from './netbox-notice';
import { NetboxSyncCounts } from './netbox-planner';
import { isNetboxErrorCode, NETBOX_ERROR_MESSAGES, netboxBadRequest, netboxFailureOf, type NetboxErrorCode } from './netbox-errors';
import { NetboxConnection } from './netbox.types';

// The Netbox connection lives in ai_adapter_configs, the table that already
// stores every external-system connection (GLPI ticketing, PRTG monitoring)
// with an encrypted, write-only credential. It is a new provider_kind,
// 'inventory', so nothing that lists monitoring or ticketing adapters sees it.
//
// The API token is stored as an AES-256-GCM 'encrypted' credential ref and is
// never read back: reads expose presence only.

export const NETBOX_PROVIDER_KIND = 'inventory';
export const NETBOX_PROVIDER_KEY = 'netbox';
export const NETBOX_IMPLEMENTATION = 'netbox';
// Lives in netbox.types.ts so the pure planner can read it without pulling the
// Nest/TypeORM layers in; re-exported here for the callers that already use it.
export { NETBOX_LINK_SOURCE } from './netbox.types';
export { readLastConnectionTest };

// Same values the PRTG adapter writes for the two other NOT NULL columns.
const NETBOX_ADAPTER_ENVIRONMENT = 'production';
const NETBOX_LIVE_TEST_SAFETY = 'mock_only';



export type NetboxSyncStateView = {
  status: 'never' | 'running' | 'success' | 'failure';
  trigger: 'manual' | 'scheduled' | null;
  started_at: string | null;
  finished_at: string | null;
  duration_ms: number | null;
  counts: NetboxSyncCounts | null;
  /** English sentence. The page shows it only when `error_code` is absent. */
  error: string | null;
  /**
   * Stable code the page translates (`errors:<code>`). Null on a state written
   * before codes existed, and on a run that did not fail: the page then keeps
   * `error` as stored.
   */
  error_code: NetboxErrorCode | null;
  /** Things worth saying about a run that still succeeded. */
  warnings: NetboxNotice[];
};

export type NetboxIntegrationView = {
  configured: boolean;
  enabled: boolean;
  base_url: string | null;
  credential: { present: boolean };
  request_timeout_seconds: number | null;
  insecure_tls: boolean;
  auto_sync: boolean;
  /** A synchronisation was applied by hand at least once; the hourly run waits for it. */
  manual_sync_done: boolean;
  /** Objects a manual run left for a later batch; automatic runs hold while it is not zero. */
  review_pending: number;
  default_environment: string;
  secret_writable: boolean;
  updated_at: string | null;
  /** The last connection test kept on this configuration. Null until one is recorded. */
  last_test: StoredConnectionTest | null;
};

export type NetboxIntegrationSaveInput = {
  enabled?: unknown;
  base_url?: unknown;
  api_token?: unknown;
  request_timeout_seconds?: unknown;
  insecure_tls?: unknown;
  auto_sync?: unknown;
  default_environment?: unknown;
};

export type NetboxTestInput = {
  base_url?: unknown;
  api_token?: unknown;
  insecure_tls?: unknown;
  request_timeout_seconds?: unknown;
};

export type NetboxMappingView = {
  role_map: Record<string, string>;
  site_map: Record<string, string>;
  /** Netbox platform slug -> KANAP operating system code. Not an import filter. */
  os_map: Record<string, string>;
  /** Netbox cluster id -> KANAP cluster asset id. Not an import filter. */
  cluster_map: Record<string, string>;
  /** Netbox cluster id -> its Netbox name when the match was saved, for display only. */
  cluster_names: Record<string, string>;
  /**
   * Keys the person set to "Do not import". Kept out of the maps above, so a
   * count of mapped rows and every reader of those maps stays as it is.
   */
  declined_roles: string[];
  declined_sites: string[];
  declined_operating_systems: string[];
  declined_clusters: string[];
};

const CLUSTER_MAP_SHAPE_MESSAGE = 'Send the cluster matches as a list of matches, or leave them out to keep the saved ones.';
const CLUSTER_MAP_ID_MESSAGE = 'A cluster match must name an asset of this workspace.';
const CLUSTER_MAP_MISSING_MESSAGE = 'A cluster match names an asset that is not in this workspace.';

const NEVER_RAN: NetboxSyncStateView = {
  status: 'never',
  trigger: null,
  started_at: null,
  finished_at: null,
  duration_ms: null,
  counts: null,
  error: null,
  error_code: null,
  warnings: [],
};

// A run that claims to still be going after an hour is a crashed run.
const STALE_RUNNING_MS = 60 * 60 * 1000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** A stored code the page can translate. Anything else is treated as absent. */
function storedSyncErrorCode(value: unknown): NetboxErrorCode | null {
  const code = textOrNull(value);
  return code && isNetboxErrorCode(code) ? code : null;
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function stringMap(value: unknown): Record<string, string> {
  const record = asRecord(value);
  if (!record) return {};
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(record)) {
    const cleanKey = textOrNull(key);
    const cleanValue = textOrNull(entry);
    if (cleanKey && cleanValue) result[cleanKey] = cleanValue;
  }
  return result;
}

function sortedKeys(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
}

/** A stored list of keys. Anything else, and a blank entry, is left out. */
function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const keys: string[] = [];
  for (const entry of value) {
    const clean = textOrNull(entry);
    if (clean) keys.push(clean);
  }
  return sortedKeys(keys);
}

/** Keys of a sent map whose value is empty: "Do not import" on that row. */
function emptyKeys(value: unknown): string[] {
  const record = asRecord(value);
  if (!record) return [];
  const keys: string[] = [];
  for (const [key, entry] of Object.entries(record)) {
    const cleanKey = textOrNull(key);
    if (cleanKey && !textOrNull(entry)) keys.push(cleanKey);
  }
  return keys;
}

/**
 * The matches a sent map keeps, and the declined keys stored beside it.
 * A real value leaves the declined list and stays in the map. An empty value
 * joins the list and stays out of the map. A key the body does not mention
 * keeps the decline it already had: the page resends the saved matches only.
 */
function applySentMap(storedDeclined: unknown, sent: unknown): { map: Record<string, string>; declined: string[] } {
  const map = stringMap(sent);
  const declined = new Set(stringList(storedDeclined));
  for (const key of Object.keys(map)) declined.delete(key);
  for (const key of emptyKeys(sent)) declined.add(key);
  return { map, declined: sortedKeys(declined) };
}

/** Declined keys that are not also mapped. A stored overlap keeps the match. */
function declinedBeside(
  stored: Record<string, unknown> | null | undefined,
  key: string,
  map: Record<string, string>,
): string[] {
  const mapped = new Set(Object.keys(map));
  return stringList(stored?.[key]).filter((item) => !mapped.has(item));
}

function storeDeclined(metadata: Record<string, unknown>, key: string, declined: string[]): void {
  if (declined.length === 0) delete metadata[key];
  else metadata[key] = declined;
}

/**
 * The matches an audit entry of a mapping save keeps: the five maps, and a
 * declined list when that kind has one. Nothing else of the connection.
 */
function mappingAuditView(metadata: unknown) {
  const stored = asRecord(metadata);
  const roleMap = stringMap(stored?.role_map);
  const siteMap = stringMap(stored?.site_map);
  const osMap = stringMap(stored?.os_map);
  const clusterMap = stringMap(stored?.cluster_map);
  const view: Record<string, unknown> = {
    role_map: roleMap,
    site_map: siteMap,
    os_map: osMap,
    cluster_map: clusterMap,
    cluster_names: stringMap(stored?.cluster_names),
  };
  const declined = {
    declined_roles: declinedBeside(stored, 'declined_roles', roleMap),
    declined_sites: declinedBeside(stored, 'declined_sites', siteMap),
    declined_operating_systems: declinedBeside(stored, 'declined_operating_systems', osMap),
    declined_clusters: declinedBeside(stored, 'declined_clusters', clusterMap),
  };
  for (const [key, list] of Object.entries(declined)) {
    if (list.length > 0) view[key] = list;
  }
  return view;
}

/** Longest Netbox address accepted, in characters. */
export const NETBOX_ADDRESS_MAX_LENGTH = 2048;

/** A token travels in a request header: visible ASCII characters only, without a space. */
function assertNetboxToken(token: string): void {
  if (!/^[\x21-\x7e]+$/.test(token.trim())) throw netboxBadRequest('netbox_token_invalid');
}

export function normalizeNetboxAddress(raw: string): string {
  if (String(raw || '').trim().length > NETBOX_ADDRESS_MAX_LENGTH) {
    throw netboxBadRequest('netbox_address_too_long');
  }
  const trimmed = normalizeNetboxBaseUrl(raw);
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw netboxBadRequest('netbox_base_url_invalid');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw netboxBadRequest('netbox_base_url_invalid');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw netboxBadRequest('netbox_base_url_invalid');
  }
  return trimmed;
}

/** Reads a stored sync state, downgrading a run that has been stuck for an hour. */
export function readSyncState(metadata: Record<string, unknown> | null, nowMs = Date.now()): NetboxSyncStateView {
  const raw = asRecord(metadata?.sync_state);
  if (!raw) return NEVER_RAN;
  const state: NetboxSyncStateView = {
    status: ['never', 'running', 'success', 'failure'].includes(String(raw.status))
      ? raw.status as NetboxSyncStateView['status']
      : 'never',
    trigger: raw.trigger === 'manual' || raw.trigger === 'scheduled' ? raw.trigger : null,
    started_at: textOrNull(raw.started_at),
    finished_at: textOrNull(raw.finished_at),
    duration_ms: typeof raw.duration_ms === 'number' ? raw.duration_ms : null,
    counts: asRecord(raw.counts) as NetboxSyncCounts | null,
    error: textOrNull(raw.error),
    error_code: storedSyncErrorCode(raw.error_code),
    warnings: (Array.isArray(raw.warnings) ? raw.warnings : [])
      .map((entry) => netboxNoticeFromStore(asRecord(entry)?.code, asRecord(entry)?.params))
      .filter((notice): notice is NetboxNotice => notice != null),
  };
  if (state.status === 'running') {
    const startedMs = state.started_at ? Date.parse(state.started_at) : NaN;
    if (!Number.isFinite(startedMs) || nowMs - startedMs > STALE_RUNNING_MS) {
      return {
        ...state,
        status: 'failure',
        error: NETBOX_ERROR_MESSAGES.netbox_sync_interrupted,
        error_code: 'netbox_sync_interrupted',
      };
    }
  }
  return state;
}

@Injectable()
export class NetboxConfigService {
  constructor(private readonly cipher: AiSecretCipherService) {}

  private repo(manager: EntityManager) {
    return manager.getRepository(AiAdapterConfig);
  }

  /**
   * `forUpdate` locks the row until the transaction ends: every path that saves the
   * configuration reads it that way, so a save running at the same time waits and then
   * reads what this one wrote, instead of writing its stale address or token back.
   */
  async getConfig(
    manager: EntityManager,
    tenantId: string,
    opts?: { forUpdate?: boolean },
  ): Promise<AiAdapterConfig | null> {
    return this.repo(manager).findOne({
      where: {
        tenant_id: tenantId,
        provider_kind: NETBOX_PROVIDER_KIND,
        provider_key: NETBOX_PROVIDER_KEY,
      },
      ...(opts?.forUpdate ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
  }

  toView(config: AiAdapterConfig | null): NetboxIntegrationView {
    const metadata = asRecord(config?.metadata_json);
    const credential = parseCredentialRef(config?.credential_ref_json);
    const present = !!credential && credential.kind !== 'none';
    const baseUrl = textOrNull(config?.base_url);
    return {
      configured: !!config && !!baseUrl && present,
      enabled: config?.enabled === true,
      base_url: baseUrl,
      credential: { present },
      request_timeout_seconds: config?.timeout_seconds ?? null,
      insecure_tls: metadata?.insecure_tls === true,
      auto_sync: metadata?.auto_sync === true,
      manual_sync_done: typeof metadata?.first_manual_sync_at === 'string'
        && !(Number(metadata?.review_pending) > 0),
      review_pending: Math.max(0, Math.floor(Number(metadata?.review_pending)) || 0),
      default_environment: textOrNull(metadata?.default_environment) ?? 'prod',
      secret_writable: this.cipher.canEncrypt(),
      updated_at: config?.updated_at instanceof Date
        ? config.updated_at.toISOString()
        : textOrNull(config?.updated_at),
      last_test: readLastConnectionTest(metadata),
    };
  }

  /**
   * Keeps the outcome of the connection test on the existing configuration.
   * Writes only `metadata_json.last_connection_test`: the call to Netbox can
   * take minutes, and a save made meanwhile (address, token, mappings, sync
   * state) must survive. The row must still hold the address and token the test
   * used, otherwise the outcome describes values that are gone and is dropped.
   * Returns whether the outcome was written.
   */
  async recordConnectionTest(
    manager: EntityManager,
    config: AiAdapterConfig,
    result: StoredConnectionTest,
  ): Promise<boolean> {
    return recordAdapterConnectionTest(manager, config, result);
  }

  getMapping(config: AiAdapterConfig | null): NetboxMappingView {
    const metadata = asRecord(config?.metadata_json);
    const roleMap = stringMap(metadata?.role_map);
    // An earlier build keyed virtual machines differently; read it as the
    // current key so a saved mapping keeps working without a data migration.
    if (roleMap[NETBOX_LEGACY_VM_ROLE_SLUG] && !roleMap[NETBOX_VIRTUAL_MACHINES_SLUG]) {
      roleMap[NETBOX_VIRTUAL_MACHINES_SLUG] = roleMap[NETBOX_LEGACY_VM_ROLE_SLUG];
    }
    const siteMap = stringMap(metadata?.site_map);
    const osMap = stringMap(metadata?.os_map);
    const clusterMap = stringMap(metadata?.cluster_map);
    return {
      role_map: roleMap,
      site_map: siteMap,
      os_map: osMap,
      cluster_map: clusterMap,
      cluster_names: stringMap(metadata?.cluster_names),
      declined_roles: declinedBeside(metadata, 'declined_roles', roleMap),
      declined_sites: declinedBeside(metadata, 'declined_sites', siteMap),
      declined_operating_systems: declinedBeside(metadata, 'declined_operating_systems', osMap),
      declined_clusters: declinedBeside(metadata, 'declined_clusters', clusterMap),
    };
  }

  /** Partial save: a key that is not sent keeps its stored value. */
  async save(
    manager: EntityManager,
    tenantId: string,
    input: NetboxIntegrationSaveInput,
    opts?: { userId?: string | null; sourceRef?: string | null },
  ): Promise<NetboxIntegrationView> {
    const existing = await this.getConfig(manager, tenantId, { forUpdate: true });
    const metadata: Record<string, unknown> = { ...(asRecord(existing?.metadata_json) ?? {}) };

    let baseUrl = textOrNull(existing?.base_url);
    if (input.base_url !== undefined) {
      const raw = textOrNull(input.base_url);
      if (!raw && existing && (textOrNull(existing.base_url) || existing.credential_ref_json)) {
        // An empty address removes the saved connection, as for GLPI. Once removed, it
        // is refused again below, as with nothing saved.
        return this.removeConnection(manager, tenantId, existing, opts);
      }
      if (!raw) throw netboxBadRequest('netbox_base_url_invalid');
      try {
        baseUrl = normalizeNetboxAddress(raw);
        assertPublicHttpUrl(baseUrl); // SSRF: blocks internal targets in cloud, no-op on-prem
      } catch (error) {
        throw netboxBadRequest(netboxFailureOf(error).code);
      }
    }
    if (!baseUrl) throw netboxBadRequest('netbox_base_url_invalid');

    let timeoutSeconds = existing?.timeout_seconds ?? null;
    if (input.request_timeout_seconds !== undefined) {
      const raw = input.request_timeout_seconds;
      if (raw === null || (typeof raw === 'string' && !raw.trim())) {
        timeoutSeconds = null;
      } else {
        const parsed = Number(raw);
        if (!Number.isInteger(parsed) || parsed < NETBOX_MIN_TIMEOUT_SECONDS || parsed > NETBOX_MAX_TIMEOUT_SECONDS) {
          throw netboxBadRequest('netbox_timeout_invalid');
        }
        timeoutSeconds = parsed;
      }
    }

    if (input.insecure_tls !== undefined) {
      metadata.insecure_tls = input.insecure_tls === true;
    }
    if (input.auto_sync !== undefined) {
      metadata.auto_sync = input.auto_sync === true;
    }
    if (input.default_environment !== undefined) {
      const value = String(textOrNull(input.default_environment) ?? '').toLowerCase();
      if (!ENVIRONMENTS.includes(value as (typeof ENVIRONMENTS)[number])) {
        throw new BadRequestException(`"${input.default_environment}" is not a known environment.`);
      }
      metadata.default_environment = value;
    }

    // Write-only credential: an omitted or empty token keeps the stored one, as
    // long as the address stays the same. A stored token only goes to the address
    // it was entered for: a new address empties it unless this request brings one.
    let credentialRef = existing?.credential_ref_json ?? null;
    const token = textOrNull(input.api_token);
    const destinationChanged = !!existing && !sameSecretDestination(existing.base_url, baseUrl);
    if (token) {
      assertNetboxToken(token);
      credentialRef = this.encryptedCredentialRef(token);
    } else if (destinationChanged && credentialRef) {
      credentialRef = null;
    }
    if (destinationChanged) {
      // Another server: its first import is read by a person before the hourly run
      // applies anything, as after a removal, and the last run shown was the previous
      // server's. The matches by name and the hourly setting stay; a cluster is matched by
      // its id, which is another cluster's there.
      delete metadata.first_manual_sync_at;
      delete metadata.review_pending;
      delete metadata.sync_state;
      delete metadata.cluster_map;
      delete metadata.cluster_names;
      delete metadata.declined_clusters;
    }
    // A new address or a new token makes the stored connection test describe a
    // configuration that is gone. An empty token keeps the stored secret, so
    // the test still applies.
    const addressChanged = !!existing && textOrNull(existing.base_url) !== baseUrl;
    const tokenChanged = !!existing && !!token;
    const secretReplaced = tokenChanged && !!existing?.credential_ref_json && !destinationChanged;

    const enabled = booleanOr(input.enabled, existing?.enabled ?? false);
    if (enabled && !credentialRef) {
      throw netboxBadRequest(destinationChanged && existing?.credential_ref_json
        ? 'netbox_token_needed_for_address'
        : 'netbox_token_missing');
    }

    const repo = this.repo(manager);
    const entity = repo.create({
      ...(existing ?? {}),
      tenant_id: tenantId,
      provider_kind: NETBOX_PROVIDER_KIND,
      provider_key: NETBOX_PROVIDER_KEY,
      implementation: NETBOX_IMPLEMENTATION,
      environment: existing?.environment ?? NETBOX_ADAPTER_ENVIRONMENT,
      live_test_safety: existing?.live_test_safety ?? NETBOX_LIVE_TEST_SAFETY,
      enabled,
      base_url: baseUrl,
      credential_ref_json: credentialRef,
      metadata_json: metadata,
      timeout_seconds: timeoutSeconds,
      updated_at: new Date(),
      created_at: existing?.created_at ?? new Date(),
    });
    const saved = await repo.save(entity);
    await writeAuditLog(manager, {
      table: 'ai_adapter_configs',
      recordId: saved.id,
      action: existing ? 'update' : 'create',
      before: existing ? this.auditView(existing) : null,
      // A token replaced at the same address leaves both sides alike: the entry says it.
      after: { ...this.auditView(saved), ...(secretReplaced ? { secret_replaced: true } : {}) },
      userId: opts?.userId ?? null,
      sourceRef: opts?.sourceRef ?? null,
    });
    if (addressChanged || tokenChanged) {
      // Only this key. The save above may have copied the previous test into
      // its snapshot; removing it here leaves every other metadata key as it
      // stands now, including one written while the save was in flight.
      await clearAdapterConnectionTest(manager, saved.id, tenantId);
      const cleared = { ...(asRecord(saved.metadata_json) ?? {}) };
      delete cleared.last_connection_test;
      return this.toView({ ...saved, metadata_json: cleared });
    }
    return this.toView(saved);
  }

  /**
   * Removes the saved connection: the address and the token are emptied and the
   * connection is switched off, with an audit entry. What was imported stays, links to
   * Netbox included, and so do the matches, which a new connection can reuse. What
   * describes the removed server goes: its connection test, its last run, the hourly run
   * and the mark of the first import read by a person, so a new server starts with a
   * manual review.
   */
  private async removeConnection(
    manager: EntityManager,
    tenantId: string,
    existing: AiAdapterConfig,
    opts?: { userId?: string | null; sourceRef?: string | null },
  ): Promise<NetboxIntegrationView> {
    const metadata: Record<string, unknown> = { ...(asRecord(existing.metadata_json) ?? {}) };
    delete metadata.last_connection_test;
    delete metadata.sync_state;
    delete metadata.first_manual_sync_at;
    delete metadata.review_pending;
    metadata.auto_sync = false;
    const before = this.auditView(existing);
    const repo = this.repo(manager);
    const saved = await repo.save(repo.create({
      ...existing,
      tenant_id: tenantId,
      enabled: false,
      base_url: null,
      credential_ref_json: null,
      metadata_json: metadata,
      updated_at: new Date(),
    }));
    await writeAuditLog(manager, {
      table: 'ai_adapter_configs',
      recordId: saved.id,
      action: 'update',
      before,
      after: this.auditView(saved),
      userId: opts?.userId ?? null,
      sourceRef: opts?.sourceRef ?? null,
    });
    return this.toView(saved);
  }

  /** The connection settings an audit entry keeps: whether a token is stored, never the token. */
  private auditView(config: AiAdapterConfig) {
    const metadata = asRecord(config.metadata_json);
    const credential = parseCredentialRef(config.credential_ref_json);
    return {
      provider_key: config.provider_key,
      enabled: config.enabled === true,
      base_url: textOrNull(config.base_url),
      credential: { present: !!credential && credential.kind !== 'none' },
      request_timeout_seconds: config.timeout_seconds ?? null,
      insecure_tls: metadata?.insecure_tls === true,
      auto_sync: metadata?.auto_sync === true,
      default_environment: textOrNull(metadata?.default_environment) ?? 'prod',
    };
  }

  /** Full replacement of the mapping tables the body carries, with an audit entry holding the matches only. */
  async saveMapping(
    manager: EntityManager,
    tenantId: string,
    input: { role_map?: unknown; site_map?: unknown; os_map?: unknown; cluster_map?: unknown; cluster_names?: unknown },
    opts?: { userId?: string | null; sourceRef?: string | null },
  ): Promise<NetboxMappingView> {
    const existing = await this.getConfig(manager, tenantId, { forUpdate: true });
    if (!existing) {
      throw new BadRequestException('Set up the Netbox connection first, then save the matches.');
    }
    // A full replacement of both tables. Accepting one of them and silently
    // clearing the other is how a whole site mapping disappears.
    if (asRecord(input.role_map) == null || asRecord(input.site_map) == null) {
      throw new BadRequestException('Send both the role matches and the site matches together when saving.');
    }
    const metadata: Record<string, unknown> = { ...(asRecord(existing.metadata_json) ?? {}) };
    // A full replacement of the real matches. An empty value is the choice
    // "Do not import": the key leaves the map and is remembered beside it, so
    // the suggestion does not come back. A real value replaces that choice.
    const roles = applySentMap(metadata.declined_roles, input.role_map);
    const sites = applySentMap(metadata.declined_sites, input.site_map);
    metadata.role_map = roles.map;
    metadata.site_map = sites.map;
    storeDeclined(metadata, 'declined_roles', roles.declined);
    storeDeclined(metadata, 'declined_sites', sites.declined);
    // The operating system matches came later: a page that does not know about
    // them sends nothing, and that must keep the saved ones rather than clear
    // them. Sent, they are replaced in full like the other two, declines included.
    if (input.os_map !== undefined) {
      if (asRecord(input.os_map) == null) {
        throw new BadRequestException('Send the operating system matches as a list of matches, or leave them out to keep the saved ones.');
      }
      const operatingSystems = applySentMap(metadata.declined_operating_systems, input.os_map);
      metadata.os_map = operatingSystems.map;
      storeDeclined(metadata, 'declined_operating_systems', operatingSystems.declined);
    }
    // Same rule as the operating systems: a page that does not know about
    // cluster matches must not wipe the ones already saved. Sent, they replace
    // the stored map in full. Only a new or changed match has to name a cluster
    // of this workspace: a saved match whose cluster was retired or deleted
    // since stays as it is (the run reports it), so it never blocks saving the
    // other matches, and removing it is always allowed.
    if (input.cluster_map !== undefined) {
      if (asRecord(input.cluster_map) == null) {
        throw new BadRequestException(CLUSTER_MAP_SHAPE_MESSAGE);
      }
      const storedMap = stringMap(metadata.cluster_map);
      const clusterMap: Record<string, string> = {};
      const changed: Record<string, string> = {};
      for (const [clusterId, assetId] of Object.entries(stringMap(input.cluster_map))) {
        const value = assetId.toLowerCase();
        clusterMap[clusterId] = value;
        if (storedMap[clusterId]?.toLowerCase() !== value) changed[clusterId] = value;
      }
      await this.assertClusterTargets(manager, tenantId, changed);
      metadata.cluster_map = clusterMap;
      // An empty choice declines the cluster the same way as a role. Computed
      // from the body, stored only once the new targets have been accepted.
      storeDeclined(
        metadata,
        'declined_clusters',
        applySentMap(metadata.declined_clusters, input.cluster_map).declined,
      );
      // The Netbox name is kept next to each match for display. A name the
      // page did not send keeps the one stored before.
      const sentNames = stringMap(input.cluster_names);
      const storedNames = stringMap(metadata.cluster_names);
      const names: Record<string, string> = {};
      for (const clusterId of Object.keys(clusterMap)) {
        const name = sentNames[clusterId] ?? storedNames[clusterId];
        if (name) names[clusterId] = name.slice(0, 200);
      }
      metadata.cluster_names = names;
    }
    const before = mappingAuditView(existing.metadata_json);
    existing.metadata_json = metadata;
    existing.updated_at = new Date();
    await this.repo(manager).save(existing);
    await writeAuditLog(manager, {
      table: 'ai_adapter_configs',
      recordId: existing.id,
      action: 'update',
      before,
      after: mappingAuditView(metadata),
      userId: opts?.userId ?? null,
      sourceRef: opts?.sourceRef ?? null,
    });
    return this.getMapping(existing);
  }

  /**
   * Every match given names an asset of this tenant that is a cluster and is
   * not retired. A miss says nothing about any other workspace.
   */
  private async assertClusterTargets(
    manager: EntityManager,
    tenantId: string,
    clusterMap: Record<string, string>,
  ): Promise<void> {
    const ids = [...new Set(Object.values(clusterMap))];
    if (ids.length === 0) return;
    if (ids.some((id) => !isUuid(id))) {
      throw new BadRequestException(CLUSTER_MAP_ID_MESSAGE);
    }
    const rows: Array<{ id: string; name: string; is_cluster: boolean; status: string | null }> = await manager.query(
      `SELECT id, name, is_cluster, status
       FROM assets
       WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [tenantId, ids],
    );
    const byId = new Map(rows.map((row) => [String(row.id).toLowerCase(), row]));
    for (const id of ids) {
      const asset = byId.get(id.toLowerCase());
      if (!asset) throw new BadRequestException(CLUSTER_MAP_MISSING_MESSAGE);
      if (asset.is_cluster !== true) {
        throw new BadRequestException(`"${asset.name}" is not a cluster, so it cannot be matched.`);
      }
      if (String(asset.status ?? '').toLowerCase() === 'retired') {
        throw new BadRequestException(`"${asset.name}" is retired, so it cannot be matched to a Netbox cluster.`);
      }
    }
  }

  /**
   * Builds the connection the client needs. `overrides` carries the values an
   * administrator typed in the test dialog but has not saved yet.
   */
  buildConnection(
    config: AiAdapterConfig | null,
    overrides?: { baseUrl?: string | null; token?: string | null; insecureTls?: boolean; timeoutSeconds?: number | null },
  ): NetboxConnection {
    const metadata = asRecord(config?.metadata_json);
    const baseUrl = overrides?.baseUrl ?? textOrNull(config?.base_url);
    if (!baseUrl) {
      throw netboxBadRequest('netbox_base_url_invalid');
    }
    // The stored token is only sent to the stored address: another address needs
    // its token in the request.
    if (!overrides?.token && config?.credential_ref_json && !sameSecretDestination(baseUrl, config.base_url)) {
      throw netboxBadRequest('netbox_token_needed_for_address');
    }
    const token = overrides?.token ?? this.revealToken(config);
    assertNetboxToken(token);
    const timeoutSeconds = overrides?.timeoutSeconds ?? config?.timeout_seconds ?? null;
    return {
      baseUrl: normalizeNetboxAddress(baseUrl),
      token,
      insecureTls: overrides?.insecureTls ?? metadata?.insecure_tls === true,
      requestTimeoutMs: typeof timeoutSeconds === 'number' && Number.isFinite(timeoutSeconds)
        ? clampNetboxTimeoutSeconds(timeoutSeconds) * 1000
        : null,
    };
  }

  /**
   * Decrypts the stored token. Only the 'encrypted' credential shape the save
   * path writes is supported; operator-managed indirections are not offered
   * for this integration.
   */
  private revealToken(config: AiAdapterConfig | null): string {
    const credential = parseCredentialRef(config?.credential_ref_json);
    if (!credential || credential.kind === 'none') {
      throw netboxBadRequest('netbox_token_missing');
    }
    if (credential.kind !== 'encrypted') {
      throw netboxBadRequest('netbox_token_unreadable');
    }
    try {
      return this.cipher.decrypt(credential.ciphertext);
    } catch {
      throw netboxBadRequest('netbox_token_unreadable');
    }
  }

  readSyncState(config: AiAdapterConfig | null, nowMs = Date.now()): NetboxSyncStateView {
    return readSyncState(asRecord(config?.metadata_json), nowMs);
  }

  /**
   * Persists the run state; the page polls GET /netbox/status for it. Returns the address
   * the state was written for, or null when nothing was written.
   *
   * `runFor` is the address returned when the run started. A run that ends after its
   * connection was removed, or moved to another server, writes nothing: its outcome
   * describes a server that is gone, and its first-import mark would let the hourly run
   * import the next server with nobody having read it. A save that removes or moves the
   * connection clears the state the run started, so nothing is left showing it as running.
   */
  async writeSyncState(
    manager: EntityManager,
    tenantId: string,
    state: NetboxSyncStateView,
    opts?: { runFor?: string | null },
  ): Promise<string | null> {
    const config = await this.getConfig(manager, tenantId, { forUpdate: true });
    if (!config) return null;
    const baseUrl = textOrNull(config.base_url);
    if (opts && 'runFor' in opts && (!baseUrl || !opts.runFor || !sameSecretDestination(baseUrl, opts.runFor))) {
      return null;
    }
    const metadata: Record<string, unknown> = { ...(asRecord(config.metadata_json) ?? {}) };
    metadata.sync_state = state;
    // The hourly run waits for this: a first import is read and applied by a
    // person before anything is allowed to apply changes on its own. A manual
    // run that left objects for a later batch has not finished that review:
    // the hourly run would import them with nobody having read them. So the
    // number still waiting is kept, the hourly run holds while it is not zero,
    // and the first-import mark is only set by a run that left nothing behind.
    if (state.status === 'success' && state.trigger === 'manual') {
      const deferred = Number(state.counts?.deferred) || 0;
      metadata.review_pending = deferred;
      if (deferred === 0 && !metadata.first_manual_sync_at) {
        metadata.first_manual_sync_at = state.finished_at ?? new Date().toISOString();
      }
    }
    config.metadata_json = metadata;
    config.updated_at = new Date();
    await this.repo(manager).save(config);
    return baseUrl;
  }

  private encryptedCredentialRef(material: string): Record<string, unknown> {
    // AiSecretCipherService.encrypt throws a plain-language BadRequest when
    // SETTINGS_ENCRYPTION_SECRET is not configured: let it propagate.
    const ref: ProviderCredentialRef = {
      kind: 'encrypted',
      ciphertext: this.cipher.encrypt(material),
      material_shape: 'api_token',
    };
    return ref as unknown as Record<string, unknown>;
  }
}
