import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('interface_instance_companies')
@Index(['tenant_id', 'interface_instance_id', 'company_id'], { unique: true })
@Index(['tenant_id', 'company_id'])
export class InterfaceInstanceCompany {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid', { default: () => 'app_current_tenant()' })
  tenant_id!: string;

  @Column('uuid')
  interface_instance_id!: string;

  @Column('uuid')
  company_id!: string;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;
}
