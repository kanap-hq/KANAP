import { Column, Entity, PrimaryColumn } from 'typeorm';

/** The last test of the settings: its result only, never what the server sent. */
export type OidcLastTest = {
  ok: boolean;
  code: string | null;
  detail: string | null;
  at: string;
};

/** The OpenID Connect server a workspace signs in with (migration 1856810000000). */
@Entity('tenant_oidc_settings')
export class TenantOidcSettings {
  @PrimaryColumn('uuid')
  tenant_id!: string;

  @Column('text')
  display_name!: string;

  @Column('text')
  issuer!: string;

  @Column('text')
  client_id!: string;

  @Column('text', { select: false })
  client_secret_encrypted!: string;

  @Column('text')
  scopes!: string;

  @Column('text')
  email_claim!: string;

  @Column('boolean')
  require_verified_email!: boolean;

  /** Changes with every setting a sign-in uses. */
  @Column('uuid')
  revision!: string;

  /** The revision a test sign-in last succeeded with. */
  @Column('uuid', { nullable: true })
  tested_revision!: string | null;

  @Column('jsonb', { nullable: true })
  last_test!: OidcLastTest | null;

  @Column('timestamptz')
  created_at!: Date;

  @Column('timestamptz')
  updated_at!: Date;
}
