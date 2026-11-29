import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * The e-mail settings of the installation set on the screen (installation/email-installation-settings.domain.ts).
 * One row (`singleton`), no `tenant_id`, no row level security; every column stays null until it is
 * set. The service writes it in SQL and dates it; the audit entry names the author.
 */
@Entity('installation_email_settings')
export class InstallationEmailSettings {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('boolean', { default: true, unique: true })
  singleton!: true;

  @Column('text', { nullable: true })
  provider!: 'smtp' | 'resend' | null;

  @Column('text', { nullable: true })
  smtp_host!: string | null;

  @Column('integer', { nullable: true })
  smtp_port!: number | null;

  @Column('boolean', { nullable: true })
  smtp_secure!: boolean | null;

  @Column('text', { nullable: true })
  smtp_user!: string | null;

  @Column('text', { nullable: true, select: false })
  smtp_password_encrypted!: string | null;

  @Column('text', { nullable: true })
  smtp_from!: string | null;

  @Column('text', { nullable: true, select: false })
  resend_api_key_encrypted!: string | null;

  @Column('text', { nullable: true })
  resend_from_email!: string | null;

  @Column('timestamptz', { default: () => 'now()' })
  updated_at!: Date;
}
