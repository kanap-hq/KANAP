import { Column, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

/**
 * A company a deployment serves, among those of its application (migration 1856580000000). A
 * deployment without any is shared: it serves every company of its application. Written by
 * `AppInstancesService` alone; the trigger on this table keeps `app_instances.company_set_key`.
 */
@Entity('app_instance_companies')
@Index(['tenant_id', 'app_instance_id', 'application_id'])
@Unique('uq_app_instance_companies', ['tenant_id', 'app_instance_id', 'company_id'])
export class AppInstanceCompany {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  tenant_id!: string;

  @Column('uuid')
  application_id!: string;

  @Column('uuid')
  app_instance_id!: string;

  @Column('uuid')
  company_id!: string;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;
}
