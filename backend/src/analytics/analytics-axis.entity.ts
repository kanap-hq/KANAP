import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { StatusState } from '../common/status';

export const AXIS_APPLIES_TO = ['opex', 'capex'] as const;
export type AxisAppliesTo = (typeof AXIS_APPLIES_TO)[number];

/**
 * An analytics dimension of a tenant ("axis" in code, "dimension" in the UI).
 * Each budget line holds at most one value per dimension. Every dimension has
 * a name, and none stands apart from the others.
 */
@Entity('analytics_axes')
export class AnalyticsAxis {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid', { default: () => 'app_current_tenant()' })
  tenant_id!: string;

  @Column('text')
  code!: string;

  @Column('text')
  name!: string;

  @Column('text', { nullable: true })
  description!: string | null;

  @Column('int', { default: 0 })
  sort_order!: number;

  /** The budget lines the dimension applies to: OPEX only, CAPEX only, or both (null). */
  @Column('text', { nullable: true })
  applies_to!: AxisAppliesTo | null;

  /**
   * A new line of a type it applies to must hold a value on it, and a held value cannot be
   * cleared. Checked only while the dimension is enabled.
   */
  @Column('boolean', { default: false })
  required!: boolean;

  /**
   * Open values (spec §3.5 of planning/data-scoped-access): anyone who may modify a line adds a
   * value from the line's picker or the budget file. Closed (false), values come from the
   * dimension page only.
   */
  @Column('boolean', { default: false })
  open_values!: boolean;

  @Column({
    type: 'enum',
    enum: StatusState,
    enumName: 'status_state',
    default: StatusState.ENABLED,
  })
  status!: StatusState;

  @Column('timestamptz', { nullable: true })
  disabled_at!: Date | null;

  @Column('timestamptz', { default: () => 'now()' })
  created_at!: Date;

  /** Kept by the database (migration 1856270000000): never written by TypeORM, see touchUpdatedAt. */
  @Column({ type: 'timestamptz', default: () => 'now()', update: false })
  updated_at!: Date;
}
