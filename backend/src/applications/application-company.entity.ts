import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('application_companies')
@Index(['tenant_id', 'application_id', 'company_id'], { unique: true })
@Index(['tenant_id', 'company_id'])
export class ApplicationCompany {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  tenant_id!: string;

  @Column('uuid')
  application_id!: string;

  @Column('uuid')
  company_id!: string;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;
}

