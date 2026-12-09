import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('portfolio_project_opex')
@Index(['project_id', 'opex_id'], { unique: true })
export class PortfolioProjectOpex {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  tenant_id!: string;

  @Column('uuid')
  project_id!: string;

  @Column('uuid')
  opex_id!: string;

  /**
   * The share of the line per fiscal year in the costs of the project: `{ "2026": { "pct": 10 } }` or
   * `{ "2026": { "amount": 3000 } }`, the last value entered; a year absent counts the whole line.
   */
  @Column('jsonb', { default: () => "'{}'::jsonb" })
  shares!: Record<string, { pct: number } | { amount: number }>;

  /** The team members the line covers: their time is not counted again (user ids, no key). */
  @Column('jsonb', { default: () => "'[]'::jsonb" })
  covered_user_ids!: string[];

  /**
   * The row of the line each covered member's time is valued at, by user id:
   * `{ "<user id>": { "row_key": "...", "label": "Senior consultant" } }`; a member without one takes
   * the cost of their contributor profile (`portfolio-cost-rate-rows.ts`).
   */
  @Column('jsonb', { default: () => "'{}'::jsonb" })
  covered_rate_rows!: Record<string, { row_key: string; label: string }>;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;
}
