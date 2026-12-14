import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('interface_shared_legs')
@Index(['tenant_id', 'id'], { unique: true })
@Index(['tenant_id', 'id', 'leg_type'], { unique: true })
@Index(['tenant_id', 'business_application_id'])
@Index(['tenant_id', 'middleware_application_id'])
export class InterfaceSharedLeg {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid', { default: () => 'app_current_tenant()' })
  tenant_id!: string;

  @Column('text')
  name!: string;

  @Column('text')
  leg_type!: 'extract' | 'load';

  @Column('uuid')
  business_application_id!: string;

  @Column('uuid')
  middleware_application_id!: string;

  @Column('text')
  trigger_type!: string;

  @Column('text')
  integration_pattern!: string;

  @Column('text')
  data_format!: string;

  @Column('text', { nullable: true })
  job_name!: string | null;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;

  @Column({ type: 'timestamptz', default: () => 'now()', update: false })
  updated_at!: Date;
}
