import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('interface_bindings')
@Index(['tenant_id', 'interface_id'])
@Index(['tenant_id', 'interface_leg_id', 'environment'])
@Index(['tenant_id', 'interface_instance_id', 'interface_leg_id'])
@Index(['tenant_id', 'id', 'is_private'], { unique: true })
@Index(['tenant_id', 'interface_leg_id', 'interface_id'])
@Index(['tenant_id', 'shared_leg_id', 'interface_leg_id'])
@Index(['tenant_id', 'interface_instance_id', 'interface_id', 'environment'])
@Index(['tenant_id', 'job_runner_instance_id'])
@Index(['tenant_id', 'job_runner_asset_id'])
@Index(['tenant_id', 'source_instance_id'])
@Index(['tenant_id', 'target_instance_id'])
@Index(['tenant_id', 'integration_tool_application_id'])
@Index(['tenant_id', 'shared_config_id', 'shared_leg_id', 'source_instance_id', 'target_instance_id'])
export class InterfaceBinding {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  tenant_id!: string;

  @Column('uuid')
  interface_id!: string;

  @Column('uuid')
  interface_leg_id!: string;

  @Column('uuid')
  interface_instance_id!: string;

  @Column('uuid', { nullable: true })
  shared_config_id!: string | null;

  @Column('uuid', { nullable: true })
  shared_leg_id!: string | null;

  @Column({ type: 'boolean', default: true, insert: false, update: false, select: false })
  is_private!: boolean;

  @Column('text')
  environment!: string;

  @Column('uuid')
  source_instance_id!: string;

  @Column('uuid')
  target_instance_id!: string;

  @Column('text', { nullable: true })
  source_endpoint!: string | null;

  @Column('text', { nullable: true })
  target_endpoint!: string | null;

  @Column('text', { nullable: true })
  trigger_type?: string | null;

  @Column('text', { nullable: true })
  integration_pattern?: string | null;

  @Column('text', { nullable: true })
  trigger_details!: string | null;

  @Column('text', { nullable: true })
  result_name!: string | null;

  @Column('uuid', { nullable: true })
  job_runner_instance_id!: string | null;

  @Column('uuid', { nullable: true })
  job_runner_asset_id!: string | null;

  @Column('text', { nullable: true })
  produced_format!: string | null;

  @Column('text', { nullable: true })
  env_job_name!: string | null;

  @Column('text', { nullable: true })
  authentication_mode!: string | null;

  @Column('text', { nullable: true })
  monitoring_url!: string | null;

  @Column('text', { nullable: true })
  env_notes!: string | null;

  @Column('text', { default: 'proposed', nullable: true })
  status!: string | null;

  @Column('uuid', { nullable: true })
  integration_tool_application_id!: string | null;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;

  @Column('timestamptz', { default: () => 'now()' })
  updated_at!: Date;
}
