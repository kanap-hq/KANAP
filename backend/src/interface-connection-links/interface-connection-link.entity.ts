import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('interface_connection_links')
@Index(['tenant_id', 'interface_binding_id'])
@Index(['tenant_id', 'connection_id'])
@Index(['tenant_id', 'interface_binding_id', 'connection_id'], { unique: true })
@Index(['tenant_id', 'interface_binding_id', 'private_binding'])
@Index(['tenant_id', 'shared_config_id', 'connection_id'], { unique: true })
export class InterfaceConnectionLink {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  tenant_id!: string;

  @Column('uuid', { nullable: true })
  interface_binding_id!: string | null;

  @Column('uuid', { nullable: true })
  shared_config_id!: string | null;

  @Column({ type: 'boolean', default: true, insert: false, update: false, select: false })
  private_binding!: boolean;

  @Column('uuid')
  connection_id!: string;

  @Column('text', { nullable: true })
  notes!: string | null;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;

  @Column('timestamptz', { default: () => 'now()' })
  updated_at!: Date;
}
