import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('interface_bindings')
@Index(['tenant_id', 'interface_id'])
@Index(['tenant_id', 'interface_leg_id', 'environment'])
@Index(['tenant_id', 'interface_instance_id', 'interface_leg_id'])
@Index(['tenant_id', 'id'], { unique: true })
@Index(['tenant_id', 'interface_leg_id', 'interface_id'])
@Index(['tenant_id', 'interface_instance_id', 'interface_id', 'environment'])
@Index(['tenant_id', 'source_instance_id'])
@Index(['tenant_id', 'target_instance_id'])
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

  @Column('text')
  environment!: string;

  @Column('uuid')
  source_instance_id!: string;

  @Column('uuid')
  target_instance_id!: string;

  @Column('text', { default: 'proposed' })
  status!: string;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;

  @Column('timestamptz', { default: () => 'now()' })
  updated_at!: Date;
}
