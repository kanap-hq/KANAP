import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AiSecretCipherService } from '../../ai/ai-secret-cipher.service';
import { writeAuditLog } from '../../audit/audit.service';
import { Features } from '../../config/features';
import { lockTenantConnectionForChange } from '../entra-link-confirmation';
import type { OidcFailure } from './oidc-failure';
import { normalizeIssuer, OidcClientSettings } from './oidc-protocol.service';
import { OidcLastTest, TenantOidcSettings } from './tenant-oidc-settings.entity';

/** What the Authentication page sends; the secret only when it is new. */
export type OidcSettingsInput = {
  display_name: string;
  issuer: string;
  client_id: string;
  client_secret?: string;
  scopes?: string;
  email_claim?: string;
  require_verified_email?: boolean;
};

/** What a sign-in works with, and the settings it belongs to. */
export type OidcConnection = { client: OidcClientSettings; displayName: string; revision: string };

export const DEFAULT_OIDC_SCOPES = 'openid profile email';

/** The settings a sign-in uses: changing one asks for a new test. */
const PROTOCOL_KEYS = ['issuer', 'client_id', 'scopes', 'email_claim', 'require_verified_email'] as const;

const refusal = (Kind: typeof BadRequestException | typeof ConflictException, statusCode: number, code: string, message: string) =>
  new Kind({ statusCode, code, message });

/** `openid` first (the server answers no identity without it), each scope once. */
function normalizeScopes(raw: string | undefined): string {
  const scopes = (raw ?? '').split(/\s+/).filter(Boolean);
  if (scopes.some((scope) => !/^[\x21\x23-\x5B\x5D-\x7E]+$/.test(scope))) {
    throw refusal(BadRequestException, 400, 'OIDC_SCOPES_INVALID', 'Scopes are words separated by spaces.');
  }
  return scopes.length === 0 ? DEFAULT_OIDC_SCOPES : [...new Set(['openid', ...scopes])].join(' ');
}

/**
 * The workspace's OpenID Connect settings (`tenant_oidc_settings`) and their life: saved, tested,
 * turned on. The workspace signs in with them when `tenants.sso_provider` is 'oidc' and
 * `sso_enabled` is on; a change of a setting a sign-in uses turns `sso_enabled` off until a test
 * succeeds again. Every write holds the workspace's connection alone, as a disconnect does.
 */
@Injectable()
export class OidcSettingsService {
  constructor(private readonly cipher: AiSecretCipherService) {}

  private async read(manager: EntityManager, tenantId: string): Promise<TenantOidcSettings | null> {
    const rows = await manager.query(`SELECT * FROM tenant_oidc_settings WHERE tenant_id = $1`, [tenantId]);
    return rows[0] ?? null;
  }

  private async workspace(manager: EntityManager, tenantId: string): Promise<{ sso_provider: string; sso_enabled: boolean }> {
    const [row] = await manager.query(`SELECT sso_provider, sso_enabled FROM tenants WHERE id = $1`, [tenantId]);
    return { sso_provider: row?.sso_provider ?? 'none', sso_enabled: row?.sso_enabled === true };
  }

  private shown(row: TenantOidcSettings) {
    return {
      display_name: row.display_name,
      issuer: row.issuer,
      client_id: row.client_id,
      scopes: row.scopes,
      email_claim: row.email_claim,
      require_verified_email: row.require_verified_email,
    };
  }

  /** The state of the card: the settings without their secret, their last test, and what is missing. */
  async state(manager: EntityManager, tenantId: string) {
    const row = await this.read(manager, tenantId);
    const workspace = await this.workspace(manager, tenantId);
    const [people] = await manager.query(
      `SELECT EXISTS (
         SELECT 1 FROM users u
          WHERE u.tenant_id = $1 AND u.status = 'enabled' AND COALESCE(u.password_hash, '') <> ''
            AND EXISTS (
              SELECT 1 FROM roles r
               WHERE r.tenant_id = u.tenant_id AND lower(trim(r.role_name)) = 'administrator'
                 AND (r.id = u.role_id OR EXISTS (
                   SELECT 1 FROM user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id AND ur.role_id = r.id
                 ))
            )
       ) AS administrator_has_password`,
      [tenantId],
    );
    const active = workspace.sso_provider === 'oidc';
    return {
      settings: row ? this.shown(row) : null,
      encryption_available: this.cipher.canEncrypt(),
      email_available: Features.EMAIL_ENABLED,
      tested: !!row && row.tested_revision === row.revision,
      last_test: row?.last_test ?? null,
      active,
      sign_in_open: active && workspace.sso_enabled,
      administrator_has_password: people?.administrator_has_password === true,
    };
  }

  /** What a sign-in works with; null when the workspace does not sign in with OpenID Connect now. */
  async forSignIn(manager: EntityManager, tenantId: string): Promise<OidcConnection | null> {
    const workspace = await this.workspace(manager, tenantId);
    return workspace.sso_provider === 'oidc' && workspace.sso_enabled ? this.connection(manager, tenantId) : null;
  }

  /** The saved settings, whether they are in use or not (the test). */
  async connection(manager: EntityManager, tenantId: string): Promise<OidcConnection | null> {
    const row = await this.read(manager, tenantId);
    if (!row) return null;
    return {
      displayName: row.display_name,
      revision: row.revision,
      client: {
        issuer: row.issuer,
        clientId: row.client_id,
        clientSecret: this.secretOf(row),
        scopes: row.scopes,
        emailClaim: row.email_claim,
        requireVerifiedEmail: row.require_verified_email,
      },
    };
  }

  private secretOf(row: TenantOidcSettings): string {
    try {
      return this.cipher.decrypt(row.client_secret_encrypted);
    } catch {
      // The encryption key is missing or is another one: the secret is asked again.
      throw refusal(ConflictException, 409, 'OIDC_SECRET_UNREADABLE', 'The stored client secret cannot be read. Enter it again.');
    }
  }

  async save(manager: EntityManager, tenantId: string, actorId: string | null, input: OidcSettingsInput): Promise<void> {
    await lockTenantConnectionForChange(manager, tenantId);
    const before = await this.read(manager, tenantId);
    const workspace = await this.workspace(manager, tenantId);
    const active = workspace.sso_provider === 'oidc';
    const next = {
      display_name: input.display_name.trim(),
      issuer: normalizeIssuer(input.issuer),
      client_id: input.client_id.trim(),
      scopes: normalizeScopes(input.scopes),
      email_claim: input.email_claim?.trim() || 'email',
      require_verified_email: input.require_verified_email ?? true,
    };
    if (!next.display_name || !next.client_id) {
      throw refusal(BadRequestException, 400, 'OIDC_FIELD_REQUIRED', 'The name shown on the button and the client ID are required.');
    }
    const otherServer = !!before && before.issuer !== next.issuer;
    // The accounts are linked to identities of this server: another one starts from a disconnect.
    if (active && before?.issuer !== next.issuer) {
      throw refusal(ConflictException, 409, 'OIDC_ISSUER_LOCKED', 'Disconnect before changing the server address.');
    }
    const secret = input.client_secret?.trim() || null;
    // A stored secret is only ever sent to the server it was entered for.
    if (!secret && (!before || otherServer)) {
      throw refusal(BadRequestException, 400, 'OIDC_SECRET_REQUIRED', 'Enter the client secret.');
    }
    if (secret && !this.cipher.canEncrypt()) {
      throw refusal(ConflictException, 409, 'OIDC_ENCRYPTION_KEY_MISSING', 'Saving a secret needs SETTINGS_ENCRYPTION_SECRET in the configuration file.');
    }
    const toTest = !before || !!secret || PROTOCOL_KEYS.some((key) => before[key] !== next[key]);
    const changed = toTest || before!.display_name !== next.display_name;
    if (!changed) return;

    await manager.query(
      `INSERT INTO tenant_oidc_settings AS s
         (tenant_id, display_name, issuer, client_id, client_secret_encrypted, scopes, email_claim, require_verified_email)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (tenant_id) DO UPDATE SET
         display_name = EXCLUDED.display_name, issuer = EXCLUDED.issuer, client_id = EXCLUDED.client_id,
         client_secret_encrypted = EXCLUDED.client_secret_encrypted, scopes = EXCLUDED.scopes,
         email_claim = EXCLUDED.email_claim, require_verified_email = EXCLUDED.require_verified_email,
         revision = CASE WHEN $9 THEN gen_random_uuid() ELSE s.revision END,
         last_test = CASE WHEN $9 THEN NULL ELSE s.last_test END,
         updated_at = now()`,
      [
        tenantId, next.display_name, next.issuer, next.client_id,
        secret ? this.cipher.encrypt(secret) : before!.client_secret_encrypted,
        next.scopes, next.email_claim, next.require_verified_email, toTest,
      ],
    );
    await writeAuditLog(manager, {
      table: 'tenant_oidc_settings',
      recordId: tenantId,
      action: before ? 'update' : 'create',
      before: before ? this.shown(before) : null,
      after: { ...this.shown(next as TenantOidcSettings), ...(secret && before ? { client_secret_replaced: true } : {}) },
      userId: actorId,
    });
    if (toTest && active && workspace.sso_enabled) await this.openSignIn(manager, tenantId, actorId, false);
  }

  /** Opens or closes the workspace's sign-in while it stays connected, with its history entry. */
  private async openSignIn(manager: EntityManager, tenantId: string, actorId: string | null, open: boolean): Promise<void> {
    await manager.query(`UPDATE tenants SET sso_enabled = $2 WHERE id = $1`, [tenantId, open]);
    await writeAuditLog(manager, {
      table: 'tenants',
      recordId: tenantId,
      action: 'update',
      before: { sso_enabled: !open },
      after: { sso_enabled: open },
      userId: actorId,
      sourceRef: 'oidc-test',
    });
  }

  /**
   * Keeps the result of a test, unless the settings changed since it started (returns false). A
   * success makes these settings the tested ones, and opens the sign-in again when a change had
   * closed it. A failure leaves settings tested before as they are: the server may be down.
   */
  async recordTest(manager: EntityManager, tenantId: string, actorId: string | null, revision: string, failure: OidcFailure | null): Promise<boolean> {
    await lockTenantConnectionForChange(manager, tenantId);
    const result: OidcLastTest = { ok: !failure, code: failure?.code ?? null, detail: failure?.detail ?? null, at: new Date().toISOString() };
    const [{ count }] = await manager.query(
      `WITH changed AS (
         UPDATE tenant_oidc_settings
            SET last_test = $3::jsonb, tested_revision = CASE WHEN $4 THEN revision ELSE tested_revision END
          WHERE tenant_id = $1 AND revision = $2
         RETURNING 1
       ) SELECT count(*)::int AS count FROM changed`,
      [tenantId, revision, JSON.stringify(result), !failure],
    );
    if (count !== 1) return false;
    const workspace = await this.workspace(manager, tenantId);
    if (!failure && workspace.sso_provider === 'oidc' && !workspace.sso_enabled) await this.openSignIn(manager, tenantId, actorId, true);
    return true;
  }

  /** Turns the sign-in on for the workspace: its saved settings must have passed a test. */
  async activate(manager: EntityManager, tenantId: string, actorId: string | null): Promise<void> {
    await lockTenantConnectionForChange(manager, tenantId);
    const row = await this.read(manager, tenantId);
    const workspace = await this.workspace(manager, tenantId);
    if (workspace.sso_provider === 'oidc') return;
    if (workspace.sso_provider !== 'none') {
      throw refusal(ConflictException, 409, 'SSO_OTHER_PROVIDER', 'Disconnect Microsoft Entra ID first: a workspace has one sign-in provider.');
    }
    if (!row || row.tested_revision !== row.revision) {
      throw refusal(ConflictException, 409, 'OIDC_TEST_REQUIRED', 'Test the saved settings first.');
    }
    await manager.query(`UPDATE tenants SET sso_provider = 'oidc', sso_enabled = true WHERE id = $1`, [tenantId]);
    await writeAuditLog(manager, {
      table: 'tenants',
      recordId: tenantId,
      action: 'update',
      before: { sso_provider: 'none', sso_enabled: workspace.sso_enabled },
      after: { sso_provider: 'oidc', sso_enabled: true },
      userId: actorId,
      sourceRef: 'oidc-activate',
    });
  }

  /** Erases settings that are not in use; those in use go with the disconnect. */
  async discard(manager: EntityManager, tenantId: string, actorId: string | null): Promise<void> {
    await lockTenantConnectionForChange(manager, tenantId);
    const workspace = await this.workspace(manager, tenantId);
    if (workspace.sso_provider === 'oidc') {
      throw refusal(ConflictException, 409, 'OIDC_IN_USE', 'Disconnect first: people sign in with these settings.');
    }
    await deleteOidcSettings(manager, tenantId, actorId);
  }
}

/** Deletes the workspace's settings, their secret with them, with a history entry. */
export async function deleteOidcSettings(manager: EntityManager, tenantId: string, actorId: string | null): Promise<void> {
  const [before] = await manager.query(
    `WITH gone AS (DELETE FROM tenant_oidc_settings WHERE tenant_id = $1
       RETURNING display_name, issuer, client_id, scopes, email_claim, require_verified_email)
     SELECT * FROM gone`,
    [tenantId],
  );
  if (!before) return;
  await writeAuditLog(manager, { table: 'tenant_oidc_settings', recordId: tenantId, action: 'delete', before, after: null, userId: actorId });
}
