import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The OpenID Connect server a workspace signs in with (Keycloak or another one): one row per
 * workspace, apart from `tenants`, which is read everywhere, because it holds a secret
 * (encrypted). `revision` changes with every setting a sign-in uses; `tested_revision` is the one
 * a test sign-in last succeeded with. The workspace signs in with it once `tenants.sso_provider`
 * is 'oidc' and `sso_enabled` is on.
 */
export class TenantOidcSettings1856810000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE IF NOT EXISTS tenant_oidc_settings (
        tenant_id uuid PRIMARY KEY DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        display_name text NOT NULL,
        issuer text NOT NULL,
        client_id text NOT NULL,
        client_secret_encrypted text NOT NULL,
        scopes text NOT NULL DEFAULT 'openid profile email',
        email_claim text NOT NULL DEFAULT 'email',
        require_verified_email boolean NOT NULL DEFAULT true,
        revision uuid NOT NULL DEFAULT gen_random_uuid(),
        tested_revision uuid,
        last_test jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      DROP POLICY IF EXISTS tenant_oidc_settings_tenant_isolation ON tenant_oidc_settings;
      CREATE POLICY tenant_oidc_settings_tenant_isolation ON tenant_oidc_settings
        USING (tenant_id = app_current_tenant()) WITH CHECK (tenant_id = app_current_tenant());
      ALTER TABLE tenant_oidc_settings ENABLE ROW LEVEL SECURITY;
      ALTER TABLE tenant_oidc_settings FORCE ROW LEVEL SECURITY;
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    // Without its settings, a connected workspace would keep accounts linked to a server nobody
    // knows any more: it is disconnected first, which makes its accounts local.
    const [{ count }] = await runner.query(`SELECT count(*)::int AS count FROM tenants WHERE sso_provider = 'oidc'`);
    if (count > 0) throw new Error(`${count} workspace(s) sign in with OpenID Connect: disconnect them (Administration > Authentication) before this migration is reverted.`);
    await runner.query(`DROP TABLE IF EXISTS tenant_oidc_settings`);
  }
}
