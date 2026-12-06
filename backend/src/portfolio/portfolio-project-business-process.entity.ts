import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('portfolio_project_business_processes')
@Index(['project_id', 'business_process_id'], { unique: true })
export class PortfolioProjectBusinessProcess {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  tenant_id!: string;

  @Column('uuid')
  project_id!: string;

  @Column('uuid')
  business_process_id!: string;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;
}
