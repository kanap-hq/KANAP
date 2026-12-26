import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { UsersService } from '../users/users.service';
import { AiApiKey } from './ai-api-key.entity';
import { AiSettingsService } from './ai-settings.service';
import { McpApiKeyHashService } from './auth/mcp-api-key-hash.service';
import {
  AiMcpScope,
  buildMcpApiKeyPolicyRecord,
} from './control-plane/mcp/ai-mcp-access-policy';
import { AiTenantExecutionService } from './execution/ai-tenant-execution.service';

function redirectHostOf(uri: string | null | undefined): string | null {
  if (!uri) return null;
  try {
    return new URL(uri).hostname || null;
  } catch {
    return null;
  }
}

export type CreateAiApiKeyInput = {
  tenantId: string;
  userId: string;
  label: string;
  expiresAt?: Date | null;
  createdByUserId: string;
  mcpScopes?: AiMcpScope[];
  mcpAllowedCapabilities?: string[];
  mcpDeniedCapabilities?: string[];
  mcpRateLimitPerMinute?: number | null;
};

export type AiApiKeyRecordDto = {
  id: string;
  tenant_id: string;
  user_id: string;
  key_prefix: string;
  label: string;
  expires_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
  revoked_by_user_id: string | null;
  revocation_reason: string | null;
  mcp_scopes: string[];
  mcp_allowed_capabilities: string[];
  mcp_denied_capabilities: string[];
  mcp_max_effect: string;
  mcp_rate_limit_per_minute: number;
  created_at: string;
  created_by_user_id: string;
  credential_kind: string;
  oauth_client_id: string | null;
  oauth_client_name: string | null;
  /** The host an OAuth connection returns to (`claude.ai`, `localhost`), shown next to its name. */
  oauth_redirect_host: string | null;
};

export type AiApiKeyAuthentication = {
  apiKey: AiApiKey;
  user: Awaited<ReturnType<UsersService['findById']>>;
};

/**
 * A presented key KANAP recognises (its hash matches), or an OAuth access token whose connection
 * it recognises (McpOAuthService.authenticateAccessToken), and refuses. The MCP guard writes the
 * refusal to the MCP journal and to the general audit log, each in its own transaction, with
 * the key's id and never its value.
 */
export class McpKeyRefusedException extends UnauthorizedException {
  constructor(
    message: string,
    readonly refusal: {
      tenantId: string;
      keyId: string;
      userId: string;
      reason: 'key_revoked' | 'key_expired' | 'owner_not_allowed';
    },
  ) {
    super(message);
  }
}

type RevokeAiApiKeyOptions = {
  manager?: EntityManager;
  userId?: string | null;
  tenantId?: string;
  revocationReason?: string | null;
};

@Injectable()
export class AiApiKeysService {
  constructor(
    @InjectRepository(AiApiKey)
    private readonly repo: Repository<AiApiKey>,
    private readonly users: UsersService,
    private readonly hashService: McpApiKeyHashService,
    private readonly aiSettings: AiSettingsService,
    private readonly audit?: AuditService,
    private readonly tenantExecutor?: AiTenantExecutionService,
  ) {}

  private getRepo(manager?: EntityManager) {
    return (manager ?? this.repo.manager).getRepository(AiApiKey);
  }

  private async findWithHash(
    keyPrefix: string,
    opts?: { manager?: EntityManager; tenantId?: string },
  ): Promise<AiApiKey[]> {
    const repo = this.getRepo(opts?.manager);
    const qb = repo
      .createQueryBuilder('api_key')
      .addSelect('api_key.key_hash')
      .where('api_key.key_prefix = :keyPrefix', { keyPrefix });

    if (opts?.tenantId) {
      qb.andWhere('api_key.tenant_id = :tenantId', { tenantId: opts.tenantId });
    }

    return qb.getMany();
  }

  toView(record: AiApiKey): AiApiKeyRecordDto {
    return {
      id: record.id,
      tenant_id: record.tenant_id,
      user_id: record.user_id,
      key_prefix: record.key_prefix,
      label: record.label,
      expires_at: record.expires_at?.toISOString() ?? null,
      last_used_at: record.last_used_at?.toISOString() ?? null,
      revoked_at: record.revoked_at?.toISOString() ?? null,
      revoked_by_user_id: record.revoked_by_user_id ?? null,
      revocation_reason: record.revocation_reason ?? null,
      mcp_scopes: Array.isArray(record.mcp_scopes_json) ? [...record.mcp_scopes_json] : [],
      mcp_allowed_capabilities: Array.isArray(record.mcp_capability_allowlist_json) ? [...record.mcp_capability_allowlist_json] : [],
      mcp_denied_capabilities: Array.isArray(record.mcp_capability_denylist_json) ? [...record.mcp_capability_denylist_json] : [],
      mcp_max_effect: typeof record.mcp_max_effect === 'string' ? record.mcp_max_effect : '',
      mcp_rate_limit_per_minute: typeof record.mcp_rate_limit_per_minute === 'number' ? record.mcp_rate_limit_per_minute : 0,
      created_at: record.created_at.toISOString(),
      created_by_user_id: record.created_by_user_id,
      credential_kind: record.credential_kind ?? 'api_key',
      oauth_client_id: record.oauth_client_id ?? null,
      oauth_client_name: record.oauth_client_name ?? null,
      oauth_redirect_host: redirectHostOf(record.oauth_redirect_uri),
    };
  }

  async logAudit(
    params: Parameters<AuditService['log']>[0],
    opts?: { manager?: EntityManager; tenantId?: string },
  ) {
    if (!this.audit) {
      return;
    }
    if (opts?.manager) {
      await this.audit.log(params, { manager: opts.manager });
      return;
    }
    if (opts?.tenantId && this.tenantExecutor) {
      await this.tenantExecutor.run(
        opts.tenantId,
        async (manager) => this.audit!.log(params, { manager }),
        { transaction: false },
      );
    }
  }

  async createKey(input: CreateAiApiKeyInput, opts?: { manager?: EntityManager }) {
    const normalizedLabel = input.label.trim();
    if (!normalizedLabel) {
      throw new BadRequestException('A label is required for MCP API keys.');
    }

    // Enforce key max lifetime from tenant settings
    const settings = await this.aiSettings.find(input.tenantId, { manager: opts?.manager });
    let expiresAt = input.expiresAt ?? null;
    if (settings?.mcp_key_max_lifetime_days) {
      const maxExpiry = new Date(Date.now() + settings.mcp_key_max_lifetime_days * 86400000);
      if (!expiresAt || expiresAt.getTime() > maxExpiry.getTime()) {
        expiresAt = maxExpiry;
      }
    }

    const { rawKey, keyHash, keyPrefix } = this.hashService.generate();
    const mcpPolicy = buildMcpApiKeyPolicyRecord({
      scopes: input.mcpScopes,
      allowedCapabilities: input.mcpAllowedCapabilities,
      deniedCapabilities: input.mcpDeniedCapabilities,
      rateLimitPerMinute: input.mcpRateLimitPerMinute ?? undefined,
      maxEffect: 'read',
    });
    const repo = this.getRepo(opts?.manager);
    const record = await repo.save(repo.create({
      tenant_id: input.tenantId,
      user_id: input.userId,
      key_hash: keyHash,
      key_prefix: keyPrefix,
      label: normalizedLabel,
      expires_at: expiresAt,
      ...mcpPolicy,
      created_by_user_id: input.createdByUserId,
    }));
    await this.logAudit(
      {
        table: 'ai_api_keys',
        recordId: record.id,
        action: 'create',
        before: null,
        after: this.toView(record),
        userId: input.createdByUserId,
      },
      { manager: opts?.manager, tenantId: input.tenantId },
    );

    return {
      key: rawKey,
      record: this.toView(record),
    };
  }

  async listForUser(tenantId: string, userId: string, opts?: { manager?: EntityManager }) {
    const items = await this.getRepo(opts?.manager).find({
      where: { tenant_id: tenantId, user_id: userId },
      order: { created_at: 'DESC' },
    });
    return items.map((item) => this.toView(item));
  }

  /** Every key and connection of the workspace, each with the name of the person who owns it. */
  async listForTenant(tenantId: string, opts?: { manager?: EntityManager }) {
    const items = await this.getRepo(opts?.manager).find({
      where: { tenant_id: tenantId },
      order: { created_at: 'DESC' },
    });
    const ownerIds = Array.from(new Set(items.map((item) => item.user_id)));
    const owners: Array<{ id: string; name: string | null }> = ownerIds.length === 0
      ? []
      : await (opts?.manager ?? this.repo.manager).query(
        `SELECT id, NULLIF(TRIM(CONCAT_WS(' ', first_name, last_name)), '') AS name
         FROM users
         WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
        [tenantId, ownerIds],
      );
    const names = new Map(owners.map((owner) => [owner.id, owner.name]));
    return items.map((item) => ({ ...this.toView(item), user_name: names.get(item.user_id) ?? null }));
  }

  async findById(id: string, opts?: { manager?: EntityManager }) {
    return this.getRepo(opts?.manager).findOne({ where: { id } });
  }

  /**
   * Revokes a key or a connection. One already revoked stays as it is, date, person and reason
   * unchanged, a revocation committed since the read below included. Only the columns of the
   * revocation are written: the date of last use stays the stored one.
   */
  async revokeKey(id: string, opts?: RevokeAiApiKeyOptions) {
    const repo = this.getRepo(opts?.manager);
    const record = await repo.findOne({ where: { id } });
    if (!record) return null;
    if (record.revoked_at) return this.toView(record);
    const before = this.toView(record);
    const [{ count }] = await (opts?.manager ?? this.repo.manager).query(
      `WITH changed AS (
         UPDATE ai_api_keys
            SET revoked_at = $3,
                revoked_by_user_id = COALESCE($4, revoked_by_user_id),
                revocation_reason = COALESCE($5, revocation_reason)
          WHERE tenant_id = $1 AND id = $2 AND revoked_at IS NULL
         RETURNING 1
       ) SELECT count(*)::int AS count FROM changed`,
      [record.tenant_id, record.id, new Date(), opts?.userId ?? null, opts?.revocationReason ?? null],
    );
    const saved = await repo.findOne({ where: { id } });
    if (!saved) return null;
    if (Number(count) !== 1) return this.toView(saved);
    await this.logAudit(
      {
        table: 'ai_api_keys',
        recordId: saved.id,
        action: 'disable',
        before,
        after: this.toView(saved),
        userId: opts?.userId ?? null,
      },
      { manager: opts?.manager, tenantId: saved.tenant_id },
    );
    return this.toView(saved);
  }

  /**
   * Writes the date a key or a connection was last used, and that column alone: the row read before
   * is never written back, so a revocation committed since stays. False when the credential is
   * revoked: the caller refuses it.
   */
  async recordUse(record: AiApiKey, usedAt: Date, opts?: { manager?: EntityManager }): Promise<boolean> {
    const [{ count }] = await (opts?.manager ?? this.repo.manager).query(
      `WITH changed AS (
         UPDATE ai_api_keys SET last_used_at = $3
          WHERE tenant_id = $1 AND id = $2 AND revoked_at IS NULL
         RETURNING 1
       ) SELECT count(*)::int AS count FROM changed`,
      [record.tenant_id, record.id, usedAt],
    );
    if (Number(count) !== 1) return false;
    record.last_used_at = usedAt;
    return true;
  }

  /**
   * The owner of a key or an OAuth grant may use it: an enabled user whose primary role is a
   * custom role or Administrator. Same rule as the AI policy's permission state (ai-policy.service.ts):
   * the other system roles get no AI access, the AI roles come as additional roles.
   */
  ownerMayAuthenticate(user: AiApiKeyAuthentication['user']): boolean {
    const roleName = (user?.role?.role_name ?? '').toLowerCase();
    return !!user
      && user.status === 'enabled'
      && (!!user.role && (!user.role.is_system || roleName === 'administrator'));
  }

  async authenticatePresentedKey(
    presentedKey: string,
    opts?: { manager?: EntityManager; tenantId?: string },
  ): Promise<AiApiKeyAuthentication> {
    const keyPrefix = this.hashService.extractPrefix(presentedKey);
    if (!keyPrefix) {
      await this.logAudit(
        {
          table: 'ai_api_keys',
          action: 'update',
          before: null,
          after: { authentication: 'failed', reason: 'invalid_key_format' },
          userId: null,
          source: 'system',
        },
        { manager: opts?.manager, tenantId: opts?.tenantId },
      );
      throw new UnauthorizedException('Invalid MCP API key.');
    }

    const records = await this.findWithHash(keyPrefix, opts);
    const record = records.find(
      (candidate) => !!candidate.key_hash && this.hashService.matches(presentedKey, candidate.key_hash),
    );
    // An OAuth grant's hash is the one of its refresh token, never usable as an API key.
    if (!record || !record.key_hash || (record.credential_kind ?? 'api_key') !== 'api_key') {
      await this.logAudit(
        {
          table: 'ai_api_keys',
          recordId: null,
          action: 'update',
          before: null,
          after: {
            authentication: 'failed',
            reason: 'invalid_key',
            key_prefix: keyPrefix,
          },
          userId: null,
          source: 'system',
        },
        { manager: opts?.manager, tenantId: opts?.tenantId ?? records[0]?.tenant_id },
      );
      throw new UnauthorizedException('Invalid MCP API key.');
    }
    // Revoked, expired and owner-not-allowed refusals throw here. The guard writes the audit
    // row afterwards, in its own transaction: a write on this manager would roll back with it.
    const revoked = () => new McpKeyRefusedException('MCP API key has been revoked.', {
      tenantId: record.tenant_id,
      keyId: record.id,
      userId: record.user_id,
      reason: 'key_revoked',
    });
    if (record.revoked_at) throw revoked();
    if (record.expires_at && record.expires_at.getTime() <= Date.now()) {
      throw new McpKeyRefusedException('MCP API key has expired.', {
        tenantId: record.tenant_id,
        keyId: record.id,
        userId: record.user_id,
        reason: 'key_expired',
      });
    }

    const user = await this.users.findById(record.user_id, { manager: opts?.manager });
    if (!this.ownerMayAuthenticate(user)) {
      throw new McpKeyRefusedException('The MCP API key owner is not allowed to authenticate.', {
        tenantId: record.tenant_id,
        keyId: record.id,
        userId: record.user_id,
        reason: 'owner_not_allowed',
      });
    }

    const before = this.toView(record);
    // Revoked since it was read: refused.
    if (!(await this.recordUse(record, new Date(), { manager: opts?.manager }))) throw revoked();
    await this.logAudit(
      {
        table: 'ai_api_keys',
        recordId: record.id,
        action: 'update',
        before,
        after: this.toView(record),
        userId: record.user_id,
        source: 'system',
      },
      { manager: opts?.manager, tenantId: record.tenant_id },
    );

    return {
      apiKey: record,
      user,
    };
  }
}
