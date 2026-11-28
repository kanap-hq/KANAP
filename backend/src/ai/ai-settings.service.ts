import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { Features } from '../config/features';
import { modelKeyDestination, sameSecretDestination } from '../common/secret-destination';
import { assertPublicHttpUrl } from '../common/ssrf-guard';
import { AiModelConfig } from './ai-model-config.entity';
import { AiModelReadiness, AiModelResolverService } from './ai-model-resolver.service';
import { AiSettings } from './ai-settings.entity';
import { AiSecretCipherService } from './ai-secret-cipher.service';
import { storedTestDetail, storedTestJson, type StoredConnectionTest } from './control-plane/providers/adapter-connection-test';
import { normalizeGlpiPathname } from './glpi/glpi-url';
import { BuiltinProviderIdentity, PlatformAiConfigService } from './platform/platform-ai-config.service';
import { AiProviderRegistry } from './providers/ai-provider-registry.service';
import { PRODUCT_NAME } from '../config/product';
import { WEB_SEARCH_UNAVAILABLE } from './web-search/brave-search.service';

export type AiSettingsView = {
  id: string;
  tenant_id: string;
  chat_enabled: boolean;
  mcp_enabled: boolean;
  provider_source: 'builtin' | 'custom';
  chat_model_config_id: string | null;
  llm_provider: string | null;
  llm_endpoint_url: string | null;
  llm_model: string | null;
  mcp_key_max_lifetime_days: number | null;
  conversation_retention_days: number | null;
  web_search_enabled: boolean;
  llm_supports_vision: boolean;
  glpi_enabled: boolean;
  glpi_url: string | null;
  has_glpi_user_token: boolean;
  has_glpi_app_token: boolean;
  /** The last GLPI connection test run on the saved address and tokens. Never audited. */
  glpi_last_test: StoredConnectionTest | null;
  has_llm_api_key: boolean;
  provider_secret_writable: boolean;
  provider_validation_errors: string[];
  chat_ready: boolean;
  builtin_provider: AiBuiltinProviderView;
  created_at: string;
  updated_at: string;
};

/**
 * The KANAP included model as this workspace sees it. in_use: the assistant, or agents
 * without a model of their own, would run on it; used_by_assistant: the assistant would.
 * accepted: an administrator confirmed the platform's current identity (key).
 */
export type AiBuiltinProviderView = {
  in_use: boolean;
  used_by_assistant: boolean;
  name: string | null;
  location: string | null;
  key: string | null;
  accepted: boolean;
  accepted_at: string | null;
  accepted_by_name: string | null;
};

export const BUILTIN_PROVIDER_CHANGED = 'BUILTIN_PROVIDER_CHANGED';
export const BUILTIN_PROVIDER_CONFIRMATION_REQUIRED = 'BUILTIN_PROVIDER_CONFIRMATION_REQUIRED';

function identityBody(identity: BuiltinProviderIdentity | null) {
  return identity ? { name: identity.name, location: identity.location, key: identity.key } : null;
}

export type UpdateAiSettingsInput = {
  chat_enabled?: boolean;
  mcp_enabled?: boolean;
  provider_source?: 'builtin' | 'custom';
  chat_model_config_id?: string | null;
  llm_provider?: string | null;
  llm_api_key?: string | null;
  llm_endpoint_url?: string | null;
  llm_model?: string | null;
  mcp_key_max_lifetime_days?: number | null;
  conversation_retention_days?: number | null;
  web_search_enabled?: boolean;
  llm_supports_vision?: boolean;
  glpi_enabled?: boolean;
  glpi_url?: string | null;
  glpi_user_token?: string | null;
  glpi_app_token?: string | null;
  accept_builtin_provider_key?: string | null;
};

function normalizeNullableString(value: string | null | undefined): string | null {
  if (value == null) return null;
  const normalized = String(value).trim();
  return normalized === '' ? null : normalized;
}

function normalizeHttpUrl(value: string | null | undefined, fieldName: string): string | null {
  const normalized = normalizeNullableString(value);
  if (!normalized) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new BadRequestException(`${fieldName} must be a valid HTTP(S) URL.`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException(`${fieldName} must use http:// or https://.`);
  }
  if (parsed.username || parsed.password) {
    throw new BadRequestException(`${fieldName} must not include embedded credentials.`);
  }

  parsed.search = '';
  parsed.hash = '';
  parsed.pathname = fieldName === 'glpi_url'
    ? normalizeGlpiPathname(parsed.pathname)
    : ((parsed.pathname || '/').replace(/\/+$/, '') || '/');
  return parsed.toString();
}

/** A stored GLPI test with its detail (a failure's code, a success's response time), or null when it is not usable. */
function readGlpiLastTest(value: unknown): StoredConnectionTest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const testedAt = typeof raw.tested_at === 'string' ? raw.tested_at : '';
  if (typeof raw.ok !== 'boolean' || !testedAt || Number.isNaN(Date.parse(testedAt))) return null;
  return { ok: raw.ok, tested_at: testedAt, ...storedTestDetail(raw) };
}

/** The view an audit entry keeps: everything but the last test, which is never audited. */
function auditView(view: AiSettingsView): Omit<AiSettingsView, 'glpi_last_test'> {
  const { glpi_last_test: _lastTest, ...rest } = view;
  return rest;
}

/** A stored address in the form a save writes it today; as stored when it cannot be read. */
function storedUrlForm(value: string | null, fieldName: string): string | null {
  try {
    return normalizeHttpUrl(value, fieldName);
  } catch {
    return value;
  }
}

@Injectable()
export class AiSettingsService {
  constructor(
    @InjectRepository(AiSettings)
    private readonly repo: Repository<AiSettings>,
    private readonly providerRegistry: AiProviderRegistry,
    private readonly cipher: AiSecretCipherService,
    private readonly platformAiConfig: PlatformAiConfigService,
    private readonly modelResolver: AiModelResolverService,
    private readonly audit?: AuditService,
  ) {}

  private getRepo(manager?: EntityManager) {
    return (manager ?? this.repo.manager).getRepository(AiSettings);
  }

  /**
   * The row with its secrets. `forUpdate` locks it until the request's transaction ends: a
   * save reads it that way, so a save running at the same time waits and then reads what
   * this one wrote, instead of writing its own stale copy of the secrets back.
   */
  private async findWithSecrets(
    tenantId: string,
    manager?: EntityManager,
    opts?: { forUpdate?: boolean },
  ): Promise<AiSettings | null> {
    const repo = this.getRepo(manager);
    const query = repo
      .createQueryBuilder('settings')
      .addSelect('settings.llm_api_key_encrypted')
      .addSelect('settings.glpi_user_token_encrypted')
      .addSelect('settings.glpi_app_token_encrypted')
      .where('settings.tenant_id = :tenantId', { tenantId });
    if (opts?.forUpdate) query.setLock('pessimistic_write');
    return query.getOne();
  }

  private normalizeProviderSourceValue(value: 'builtin' | 'custom' | undefined): 'builtin' | 'custom' {
    if (Features.SINGLE_TENANT) {
      return 'custom';
    }
    return value === 'custom' ? 'custom' : 'builtin';
  }

  private async normalizeProviderSource(settings: AiSettings, manager?: EntityManager): Promise<AiSettings> {
    const nextValue = this.normalizeProviderSourceValue(settings.provider_source);
    if (settings.provider_source === nextValue) {
      return settings;
    }
    settings.provider_source = nextValue;
    settings.updated_at = new Date();
    // Only this column: a whole-row save from a read path would write back secrets that a
    // save running at the same time may have changed.
    await this.getRepo(manager).update(
      { id: settings.id, tenant_id: settings.tenant_id },
      { provider_source: nextValue, updated_at: settings.updated_at },
    );
    return settings;
  }

  async find(tenantId: string, opts?: { manager?: EntityManager }): Promise<AiSettings | null> {
    const settings = await this.findWithSecrets(tenantId, opts?.manager);
    if (!settings) {
      return null;
    }
    return this.normalizeProviderSource(settings, opts?.manager);
  }

  async get(tenantId: string, opts?: { manager?: EntityManager }): Promise<AiSettings> {
    const repo = this.getRepo(opts?.manager);
    let settings = await this.find(tenantId, opts);

    if (!settings) {
      settings = await repo.save(repo.create({
        tenant_id: tenantId,
        chat_enabled: false,
        mcp_enabled: false,
        provider_source: Features.SINGLE_TENANT ? 'custom' : 'builtin',
        web_search_enabled: false,
        llm_supports_vision: true,
        glpi_enabled: false,
        glpi_url: null,
      }));
      settings.llm_api_key_encrypted = null;
      settings.glpi_user_token_encrypted = null;
      settings.glpi_app_token_encrypted = null;
    }

    return settings;
  }

  getEffectiveProviderSource(settings: Pick<AiSettings, 'provider_source'>): 'builtin' | 'custom' {
    if (Features.SINGLE_TENANT) {
      return 'custom';
    }
    return settings.provider_source === 'custom' ? 'custom' : 'builtin';
  }

  toProviderSnapshot(settings: Pick<AiSettings, 'llm_provider' | 'llm_model' | 'llm_endpoint_url' | 'llm_api_key_encrypted'>) {
    return {
      llm_provider: settings.llm_provider,
      llm_model: settings.llm_model,
      llm_endpoint_url: settings.llm_endpoint_url,
      has_llm_api_key: !!settings.llm_api_key_encrypted,
    };
  }

  async getProviderValidationErrors(settings: AiSettings, manager?: EntityManager): Promise<string[]> {
    return (await this.getProviderReadiness(settings, manager)).errors;
  }

  /** The assistant's model readiness, checked against this settings row's confirmation of the included model. */
  async getProviderReadiness(
    settings: Pick<AiSettings, 'tenant_id' | 'chat_model_config_id' | 'builtin_accepted_key'>,
    manager?: EntityManager,
  ): Promise<AiModelReadiness> {
    return this.modelResolver.readiness(
      settings.tenant_id,
      settings.chat_model_config_id ?? null,
      manager,
      { builtinAcceptedKey: settings.builtin_accepted_key ?? null },
    );
  }

  /**
   * The assistant's model readiness without the included model's confirmation, for paths
   * that send nothing to that model (MCP, tools run by agents): valid platform settings are
   * enough there, as before the confirmation existed.
   */
  async getProviderErrorsWithoutConfirmation(settings: AiSettings, manager?: EntityManager): Promise<string[]> {
    return this.modelResolver.validationErrors(
      settings.tenant_id,
      settings.chat_model_config_id ?? null,
      manager,
      { includedModelGate: 'none' },
    );
  }

  /**
   * Readiness of the workspace's fallback model (no explicit assignment): the one agents
   * without a model of their own run on. Reuses the assistant's readiness when the
   * assistant has no assignment either.
   */
  private async getFallbackReadiness(
    tenantId: string,
    settings: Pick<AiSettings, 'chat_model_config_id' | 'builtin_accepted_key'> | null,
    manager?: EntityManager,
    assistantReadiness?: AiModelReadiness | null,
  ): Promise<AiModelReadiness> {
    if (assistantReadiness && settings && settings.chat_model_config_id == null) {
      return assistantReadiness;
    }
    return this.modelResolver.readiness(tenantId, null, manager, {
      builtinAcceptedKey: settings?.builtin_accepted_key ?? null,
    });
  }

  /**
   * True when an enabled agent of the workspace runs on the fallback model (no model of
   * its own, or one no longer active) and that fallback is the included model, not
   * confirmed: those agents are paused.
   */
  async isBuiltinConfirmationNeeded(
    tenantId: string,
    settings: Pick<AiSettings, 'chat_model_config_id' | 'builtin_accepted_key'> | null,
    manager?: EntityManager,
    assistantReadiness?: AiModelReadiness | null,
  ): Promise<boolean> {
    const fallback = await this.getFallbackReadiness(tenantId, settings, manager, assistantReadiness);
    if (fallback.errorCode !== 'builtin_not_accepted') {
      return false;
    }
    const rows: unknown[] = await (manager ?? this.repo.manager).query(
      `SELECT 1
         FROM ai_agent_definitions d
        WHERE d.tenant_id = $1
          AND d.status = 'enabled'
          AND (
            d.llm_model_config_id IS NULL
            OR NOT EXISTS (
              SELECT 1 FROM ai_model_configs c
               WHERE c.id = d.llm_model_config_id AND c.tenant_id = $1 AND c.status = 'active'
            )
          )
        LIMIT 1`,
      [tenantId],
    );
    return rows.length > 0;
  }

  private async currentBuiltinIdentity(): Promise<BuiltinProviderIdentity | null> {
    if (Features.SINGLE_TENANT) {
      return null;
    }
    return (await this.platformAiConfig.getBuiltinRuntime())?.identity ?? null;
  }

  private async userDisplayName(tenantId: string, userId: string, manager?: EntityManager): Promise<string | null> {
    const rows: Array<{ first_name: string | null; last_name: string | null }> = await (manager ?? this.repo.manager).query(
      'SELECT first_name, last_name FROM users WHERE id = $1 AND tenant_id = $2',
      [userId, tenantId],
    );
    const name = [rows[0]?.first_name, rows[0]?.last_name]
      .map((part) => String(part ?? '').trim())
      .filter(Boolean)
      .join(' ');
    return name || null;
  }

  async update(
    tenantId: string,
    input: UpdateAiSettingsInput,
    opts?: { manager?: EntityManager; userId?: string | null; sourceRef?: string | null },
  ): Promise<AiSettings> {
    const repo = this.getRepo(opts?.manager);
    const existing = await this.findWithSecrets(tenantId, opts?.manager, { forUpdate: true });
    if (existing) existing.provider_source = this.normalizeProviderSourceValue(existing.provider_source);
    const settings = existing ?? await this.get(tenantId, opts);
    const beforeView = existing ? auditView(await this.toView(settings, opts)) : null;
    const previousGlpiSecrets = [settings.glpi_url, settings.glpi_user_token_encrypted, settings.glpi_app_token_encrypted];
    // Compared in the form a save writes them, so an address stored before a change of
    // that form (an API route kept on GLPI, a query string) is not a new address.
    const previousGlpiUrl = storedUrlForm(settings.glpi_url, 'glpi_url');
    const previousLlmDestination = modelKeyDestination(
      settings.llm_provider,
      storedUrlForm(settings.llm_endpoint_url, 'llm_endpoint_url'),
    );

    if (Object.prototype.hasOwnProperty.call(input, 'chat_enabled')) {
      settings.chat_enabled = input.chat_enabled === true;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'mcp_enabled')) {
      settings.mcp_enabled = input.mcp_enabled === true;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'provider_source')) {
      settings.provider_source = this.normalizeProviderSourceValue(input.provider_source);
    }
    if (Object.prototype.hasOwnProperty.call(input, 'chat_model_config_id')) {
      const configId = normalizeNullableString(input.chat_model_config_id);
      if (configId) {
        const config = await (opts?.manager ?? this.repo.manager)
          .getRepository(AiModelConfig)
          .findOne({ where: { id: configId, tenant_id: tenantId } });
        if (!config) {
          throw new BadRequestException('AI model configuration not found.');
        }
        if (config.status !== 'active') {
          throw new BadRequestException('An archived AI model cannot be assigned.');
        }
      }
      settings.chat_model_config_id = configId;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'llm_provider')) {
      const provider = normalizeNullableString(input.llm_provider);
      if (provider && !this.providerRegistry.get(provider)) {
        throw new BadRequestException('Unsupported AI provider.');
      }
      settings.llm_provider = provider;
    }
    // A stored key replaced by a typed one leaves both sides of the entry alike: the entry says so.
    const llmKeyReplaced = !!existing && !!settings.llm_api_key_encrypted && !!normalizeNullableString(input.llm_api_key);
    if (Object.prototype.hasOwnProperty.call(input, 'llm_api_key')) {
      const raw = normalizeNullableString(input.llm_api_key);
      settings.llm_api_key_encrypted = raw ? this.cipher.encrypt(raw) : null;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'llm_endpoint_url')) {
      const normalized = normalizeHttpUrl(input.llm_endpoint_url, 'llm_endpoint_url');
      if (normalized) assertPublicHttpUrl(normalized);
      settings.llm_endpoint_url = normalized;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'llm_model')) {
      const model = normalizeNullableString(input.llm_model);
      if (model && model.length > 100) {
        throw new BadRequestException('llm_model must not exceed 100 characters.');
      }
      settings.llm_model = model;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'mcp_key_max_lifetime_days')) {
      const value = input.mcp_key_max_lifetime_days;
      if (value != null && (!Number.isInteger(value) || value <= 0)) {
        throw new BadRequestException('mcp_key_max_lifetime_days must be a positive integer.');
      }
      settings.mcp_key_max_lifetime_days = value ?? null;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'conversation_retention_days')) {
      const value = input.conversation_retention_days;
      if (value != null && (!Number.isInteger(value) || value <= 0)) {
        throw new BadRequestException('conversation_retention_days must be a positive integer.');
      }
      settings.conversation_retention_days = value ?? null;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'web_search_enabled')) {
      const wantEnabled = input.web_search_enabled === true;
      if (wantEnabled && !Features.AI_WEB_SEARCH_READY) {
        throw new BadRequestException(WEB_SEARCH_UNAVAILABLE);
      }
      settings.web_search_enabled = wantEnabled;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'llm_supports_vision')) {
      settings.llm_supports_vision = input.llm_supports_vision === true;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'glpi_enabled')) {
      settings.glpi_enabled = input.glpi_enabled === true;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'glpi_url')) {
      const normalizedGlpi = normalizeHttpUrl(input.glpi_url, 'glpi_url');
      if (normalizedGlpi) assertPublicHttpUrl(normalizedGlpi);
      // An empty address removes the connection: its tokens go (below) and the import is off.
      if (!normalizedGlpi && settings.glpi_url) settings.glpi_enabled = false;
      settings.glpi_url = normalizedGlpi;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'glpi_user_token')) {
      const raw = normalizeNullableString(input.glpi_user_token);
      settings.glpi_user_token_encrypted = raw ? this.cipher.encrypt(raw) : null;
    }
    if (Object.prototype.hasOwnProperty.call(input, 'glpi_app_token')) {
      const raw = normalizeNullableString(input.glpi_app_token);
      settings.glpi_app_token_encrypted = raw ? this.cipher.encrypt(raw) : null;
    }

    // A stored secret only goes to the address it was entered for: a new address
    // empties every secret the same request does not bring again.
    const glpiAddressChanged = !sameSecretDestination(previousGlpiUrl, settings.glpi_url);
    if (glpiAddressChanged) {
      if (!normalizeNullableString(input.glpi_user_token)) settings.glpi_user_token_encrypted = null;
      if (!normalizeNullableString(input.glpi_app_token)) settings.glpi_app_token_encrypted = null;
    }
    // A token replaced at the same address leaves both sides of the entry alike: the entry says which.
    const glpiUserTokenReplaced = !glpiAddressChanged
      && !!normalizeNullableString(input.glpi_user_token) && !!previousGlpiSecrets[1];
    const glpiAppTokenReplaced = !glpiAddressChanged
      && !!normalizeNullableString(input.glpi_app_token) && !!previousGlpiSecrets[2];
    if (
      previousLlmDestination !== modelKeyDestination(settings.llm_provider, settings.llm_endpoint_url)
      && !normalizeNullableString(input.llm_api_key)
    ) {
      settings.llm_api_key_encrypted = null;
    }

    if (Object.prototype.hasOwnProperty.call(input, 'accept_builtin_provider_key')) {
      const requestedKey = input.accept_builtin_provider_key;
      if (requestedKey == null) {
        settings.builtin_accepted_key = null;
        settings.builtin_accepted_at = null;
        settings.builtin_accepted_by = null;
      } else {
        const identity = await this.currentBuiltinIdentity();
        if (!identity || requestedKey !== identity.key) {
          throw new BadRequestException({
            code: BUILTIN_PROVIDER_CHANGED,
            message: `The ${PRODUCT_NAME} included model has changed. Review it and confirm again.`,
            builtin_provider: identityBody(identity),
          });
        }
        settings.builtin_accepted_key = identity.key;
        settings.builtin_accepted_at = new Date();
        settings.builtin_accepted_by = opts?.userId || null;
      }
    }

    const glpiConfigTouched = [
      'glpi_enabled',
      'glpi_url',
      'glpi_user_token',
      'glpi_app_token',
    ].some((field) => Object.prototype.hasOwnProperty.call(input, field));
    if (glpiConfigTouched && settings.glpi_enabled) {
      if (!settings.glpi_url) {
        throw new BadRequestException('GLPI integration requires glpi_url.');
      }
      if (!settings.glpi_user_token_encrypted) {
        throw new BadRequestException(glpiAddressChanged && previousGlpiUrl
          ? 'The GLPI address changed: enter the user token again.'
          : 'GLPI integration requires glpi_user_token.');
      }
    }

    if (settings.chat_enabled) {
      const readiness = await this.getProviderReadiness(settings, opts?.manager);
      if (readiness.errorCode === 'builtin_not_accepted') {
        // Turning the assistant on needs the included model confirmed, in this
        // payload or before. Other changes save; the assistant waits for it.
        if (input.chat_enabled === true) {
          throw new BadRequestException({
            code: BUILTIN_PROVIDER_CONFIRMATION_REQUIRED,
            message: `Confirm the ${PRODUCT_NAME} included model before turning on the assistant.`,
            builtin_provider: identityBody(readiness.builtinIdentity),
          });
        }
      } else if (readiness.errors.length > 0) {
        throw new BadRequestException({
          message: 'AI chat cannot be enabled until the provider is fully configured.',
          errors: readiness.errors,
        });
      }
    }

    settings.updated_at = new Date();
    const saved = await repo.save(settings);
    saved.llm_api_key_encrypted = settings.llm_api_key_encrypted;
    saved.glpi_user_token_encrypted = settings.glpi_user_token_encrypted;
    saved.glpi_app_token_encrypted = settings.glpi_app_token_encrypted;
    saved.glpi_last_test = settings.glpi_last_test ?? null;
    // A new address or a new token makes the stored test describe values that are gone. Only that
    // column: the save never writes it (`update: false`).
    const glpiSecretsChanged = [settings.glpi_url, settings.glpi_user_token_encrypted, settings.glpi_app_token_encrypted]
      .some((value, index) => value !== previousGlpiSecrets[index]);
    if (existing && glpiSecretsChanged && saved.glpi_last_test) {
      await this.getRepo(opts?.manager).query(
        'UPDATE ai_settings SET glpi_last_test = NULL WHERE id = $1 AND tenant_id = $2',
        [saved.id, tenantId],
      );
      saved.glpi_last_test = null;
    }
    if (this.audit) {
      await this.audit.log(
        {
          table: 'ai_settings',
          recordId: saved.id,
          action: beforeView ? 'update' : 'create',
          before: beforeView,
          after: {
            ...auditView(await this.toView(saved, opts)),
            ...(llmKeyReplaced ? { llm_api_key_replaced: true } : {}),
            ...(glpiUserTokenReplaced ? { glpi_user_token_replaced: true } : {}),
            ...(glpiAppTokenReplaced ? { glpi_app_token_replaced: true } : {}),
          },
          userId: opts?.userId ?? null,
          sourceRef: opts?.sourceRef ?? null,
        },
        { manager: opts?.manager },
      );
    }
    return saved;
  }

  /**
   * Keeps the outcome of a GLPI connection test on the settings it ran on. Writes only
   * `glpi_last_test`: the call to GLPI can take long, and a save made meanwhile must survive.
   * The row must still hold the address and tokens the test used, otherwise the outcome
   * describes values that are gone and is dropped. Returns whether the outcome was written.
   */
  async recordGlpiTest(
    manager: EntityManager,
    settings: Pick<AiSettings, 'id' | 'tenant_id' | 'glpi_url' | 'glpi_user_token_encrypted' | 'glpi_app_token_encrypted'>,
    result: StoredConnectionTest,
  ): Promise<boolean> {
    const rows = await manager.query(
      `WITH changed AS (
         UPDATE ai_settings
            SET glpi_last_test = $1::jsonb
          WHERE id = $2 AND tenant_id = $3
            AND glpi_url IS NOT DISTINCT FROM $4
            AND glpi_user_token_encrypted IS NOT DISTINCT FROM $5
            AND glpi_app_token_encrypted IS NOT DISTINCT FROM $6
          RETURNING 1
       )
       SELECT count(*)::int AS n FROM changed`,
      [
        storedTestJson(result),
        settings.id,
        settings.tenant_id,
        settings.glpi_url ?? null,
        settings.glpi_user_token_encrypted ?? null,
        settings.glpi_app_token_encrypted ?? null,
      ],
    );
    return Number(rows?.[0]?.n ?? 0) > 0;
  }

  async toView(settings: AiSettings, opts?: { manager?: EntityManager }): Promise<AiSettingsView> {
    const normalized = await this.normalizeProviderSource(settings, opts?.manager);
    const readiness = await this.getProviderReadiness(normalized, opts?.manager);
    const providerErrors = readiness.errors;

    return {
      id: normalized.id,
      tenant_id: normalized.tenant_id,
      chat_enabled: normalized.chat_enabled,
      mcp_enabled: normalized.mcp_enabled,
      provider_source: this.getEffectiveProviderSource(normalized),
      chat_model_config_id: normalized.chat_model_config_id ?? null,
      llm_provider: normalized.llm_provider,
      llm_endpoint_url: normalized.llm_endpoint_url,
      llm_model: normalized.llm_model,
      mcp_key_max_lifetime_days: normalized.mcp_key_max_lifetime_days,
      conversation_retention_days: normalized.conversation_retention_days,
      web_search_enabled: normalized.web_search_enabled,
      llm_supports_vision: normalized.llm_supports_vision !== false,
      glpi_enabled: normalized.glpi_enabled,
      glpi_url: normalized.glpi_url,
      has_glpi_user_token: !!normalized.glpi_user_token_encrypted,
      has_glpi_app_token: !!normalized.glpi_app_token_encrypted,
      glpi_last_test: readGlpiLastTest(normalized.glpi_last_test),
      has_llm_api_key: !!normalized.llm_api_key_encrypted,
      provider_secret_writable: this.cipher.canEncrypt(),
      provider_validation_errors: providerErrors,
      chat_ready: providerErrors.length === 0,
      builtin_provider: await this.toBuiltinProviderView(normalized, readiness, opts?.manager),
      created_at: normalized.created_at.toISOString(),
      updated_at: normalized.updated_at.toISOString(),
    };
  }

  private async toBuiltinProviderView(
    settings: AiSettings,
    readiness: AiModelReadiness,
    manager?: EntityManager,
  ): Promise<AiBuiltinProviderView> {
    const identity = readiness.builtinIdentity;
    const usedByAssistant = !!identity && readiness.usesBuiltin;
    // Agents without a model of their own fall back on it even when the assistant has its own.
    const usedAsFallback = !!identity && !usedByAssistant
      && (await this.getFallbackReadiness(settings.tenant_id, settings, manager, readiness)).usesBuiltin;
    const accepted = !!identity && settings.builtin_accepted_key === identity.key;
    const acceptedBy = accepted ? settings.builtin_accepted_by ?? null : null;
    return {
      in_use: usedByAssistant || usedAsFallback,
      used_by_assistant: usedByAssistant,
      name: identity?.name ?? null,
      location: identity?.location ?? null,
      key: identity?.key ?? null,
      accepted,
      accepted_at: accepted && settings.builtin_accepted_at ? new Date(settings.builtin_accepted_at).toISOString() : null,
      // Null when the user who confirmed it no longer exists: shown as "Confirmed on <date>".
      accepted_by_name: acceptedBy ? await this.userDisplayName(settings.tenant_id, acceptedBy, manager) : null,
    };
  }
}
