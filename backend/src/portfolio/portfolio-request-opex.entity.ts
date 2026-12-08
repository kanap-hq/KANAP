import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('portfolio_request_opex')
@Index(['request_id', 'opex_id'], { unique: true })
export class PortfolioRequestOpex {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  tenant_id!: string;

  @Column('uuid')
  request_id!: string;

  @Column('uuid')
  opex_id!: string;

  /**
   * The share of the line per fiscal year in the costs of the request: `{ "2026": { "pct": 10 } }` or
   * `{ "2026": { "amount": 3000 } }`, the last value entered; a year absent counts the whole line.
   */
  @Column('jsonb', { default: () => "'{}'::jsonb" })
  shares!: Record<string, { pct: number } | { amount: number }>;

  /** The team members the line covers: their time is not counted again (user ids, no key). */
  @Column('jsonb', { default: () => "'[]'::jsonb" })
  covered_user_ids!: string[];

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;
}
