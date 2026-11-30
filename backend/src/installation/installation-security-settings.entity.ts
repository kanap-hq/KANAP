import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * The security settings of the installation set on the screen (installation/security-installation-settings.domain.ts).
 * One row (`singleton`), no `tenant_id`, no row level security; every column stays null until it is
 * set. The service writes it in SQL and dates it; the audit entry names the author.
 */
@Entity('installation_security_settings')
export class InstallationSecuritySettings {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('boolean', { default: true, unique: true })
  singleton!: true;

  @Column('integer', { nullable: true })
  session_idle_seconds!: number | null;

  @Column('integer', { nullable: true })
  password_reset_link_seconds!: number | null;

  @Column('integer', { nullable: true })
  invitation_link_seconds!: number | null;

  @Column('integer', { nullable: true })
  sign_in_event_retention_days!: number | null;

  @Column('timestamptz', { default: () => 'now()' })
  updated_at!: Date;
}
