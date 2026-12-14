import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('interface_legs')
@Index(['tenant_id', 'interface_id'])
@Index(['tenant_id', 'shared_leg_id', 'leg_type'])
@Index(['tenant_id', 'id', 'interface_id'], { unique: true })
@Index(['tenant_id', 'id', 'shared_leg_id'], { unique: true })
export class InterfaceLeg {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  tenant_id!: string;

  @Column('uuid')
  interface_id!: string;

  @Column('uuid', { nullable: true })
  shared_leg_id!: string | null;

  @Column('text')
  leg_type!: 'extract' | 'transform' | 'load' | 'direct';

  @Column('text')
  from_role!: string;

  @Column('text')
  to_role!: string;

  @Column('text', { nullable: true })
  trigger_type!: string | null;

  @Column('text', { nullable: true })
  integration_pattern!: string | null;

  @Column('text', { nullable: true })
  data_format!: string | null;

  @Column('text', { nullable: true })
  job_name!: string | null;

  @Column('int')
  order_index!: number;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;

  @Column('timestamptz', { default: () => 'now()' })
  updated_at!: Date;
}

