import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * The Microsoft Entra application of the installation set on the screen (installation/entra-installation-settings.domain.ts).
 * One row (`singleton`), no `tenant_id`, no row level security; every column stays null until it is
 * set. The service writes it in SQL and dates it; the audit entry names the author.
 */
@Entity('installation_entra_settings')
export class InstallationEntraSettings {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('boolean', { default: true, unique: true })
  singleton!: true;

  @Column('text', { nullable: true })
  client_id!: string | null;

  @Column('text', { nullable: true, select: false })
  client_secret_encrypted!: string | null;

  @Column('text', { nullable: true })
  authority!: string | null;

  @Column('text', { nullable: true })
  redirect_uri!: string | null;

  @Column('timestamptz', { default: () => 'now()' })
  updated_at!: Date;
}
