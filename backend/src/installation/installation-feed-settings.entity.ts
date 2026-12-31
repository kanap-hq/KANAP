import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * The external feeds of the installation set on the screen (installation/feeds-installation-settings.domain.ts).
 * One row (`singleton`), no `tenant_id`, no row level security; every column stays null until it is
 * set. The service writes it in SQL and dates it; the audit entry names the author.
 */
@Entity('installation_feed_settings')
export class InstallationFeedSettings {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('boolean', { default: true, unique: true })
  singleton!: true;

  @Column('boolean', { nullable: true })
  vulnerability_feed_enabled!: boolean | null;

  @Column('boolean', { nullable: true })
  cve_list_feed_enabled!: boolean | null;

  @Column('boolean', { nullable: true })
  kadratis_feed_enabled!: boolean | null;

  @Column('boolean', { nullable: true })
  linux_packages_feed_enabled!: boolean | null;

  @Column('boolean', { nullable: true })
  technology_catalog_sync_enabled!: boolean | null;

  @Column('text', { nullable: true, select: false })
  nvd_api_key_encrypted!: string | null;

  @Column('timestamptz', { default: () => 'now()' })
  updated_at!: Date;
}
