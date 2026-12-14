import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('interface_shared_configs')
@Index(['tenant_id', 'id'], { unique: true })
@Index(['tenant_id', 'id', 'shared_leg_id', 'source_instance_id', 'target_instance_id'], { unique: true })
@Index(['tenant_id', 'shared_leg_id'])
@Index(['tenant_id', 'source_instance_id'])
@Index(['tenant_id', 'target_instance_id'])
@Index(['tenant_id', 'integration_tool_application_id'])
export class InterfaceSharedConfig {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid', { default: () => 'app_current_tenant()' })
  tenant_id!: string;

  @Column('uuid')
  shared_leg_id!: string;

  @Column('uuid')
  source_instance_id!: string;

  @Column('uuid')
  target_instance_id!: string;

  @Column('text', { nullable: true })
  source_endpoint!: string | null;

  @Column('text', { nullable: true })
  target_endpoint!: string | null;

  @Column('text', { nullable: true })
  trigger_details!: string | null;

  @Column('text', { nullable: true })
  env_job_name!: string | null;

  @Column('text', { nullable: true })
  authentication_mode!: string | null;

  @Column('text', { nullable: true })
  monitoring_url!: string | null;

  @Column('text', { nullable: true })
  env_notes!: string | null;

  @Column('text', { default: 'proposed' })
  status!: string;

  @Column('uuid', { nullable: true })
  integration_tool_application_id!: string | null;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;

  @Column({ type: 'timestamptz', default: () => 'now()', update: false })
  updated_at!: Date;
}
