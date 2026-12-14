import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('interface_instances')
@Index(['tenant_id', 'id'], { unique: true })
@Index(['tenant_id', 'id', 'interface_id', 'environment'], { unique: true })
@Index(['tenant_id', 'interface_id', 'environment'])
export class InterfaceInstance {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid', { default: () => 'app_current_tenant()' })
  tenant_id!: string;

  @Column('uuid')
  interface_id!: string;

  @Column('text')
  environment!: string;

  @Column('text', { nullable: true })
  name!: string | null;

  @Column('text')
  lifecycle!: string;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;

  @Column({ type: 'timestamptz', default: () => 'now()', update: false })
  updated_at!: Date;
}
