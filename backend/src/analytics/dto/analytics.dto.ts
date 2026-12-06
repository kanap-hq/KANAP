import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { StatusLifecycleDto } from '../../common/dto/status-lifecycle.dto';
import { AXIS_APPLIES_TO, AxisAppliesTo } from '../analytics-axis.entity';
import { RECOMMENDED_DIMENSION_KEYS, RecommendedDimensionKey, SEED_LANGUAGES, SeedLanguage } from '../recommended-dimensions.seed';

// Shapes only: trimming, lengths, code format, the default-dimension rules and
// tenant checks are the services'. `is_default` is not declared, so the global
// whitelist strips it: no API writes it.

export class AnalyticsAxisCreateDto extends StatusLifecycleDto {
  @IsString()
  code!: string;

  @IsOptional()
  @IsString()
  name?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsInt()
  @Min(-2147483648)
  @Max(2147483647)
  sort_order?: number;

  /** OPEX lines only, CAPEX lines only; null clears it (both), absent leaves it unchanged. */
  @IsOptional()
  @IsIn(AXIS_APPLIES_TO)
  applies_to?: AxisAppliesTo | null;

  /** A new line must hold a value on it; absent leaves it unchanged. */
  @IsOptional()
  @IsBoolean()
  required?: boolean;

  /** Anyone who may modify a line adds a value from the line or the budget file; absent leaves it unchanged. */
  @IsOptional()
  @IsBoolean()
  open_values?: boolean;
}

export class AnalyticsAxisUpdateDto extends StatusLifecycleDto {
  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  name?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsInt()
  @Min(-2147483648)
  @Max(2147483647)
  sort_order?: number;

  /** OPEX lines only, CAPEX lines only; null clears it (both), absent leaves it unchanged. */
  @IsOptional()
  @IsIn(AXIS_APPLIES_TO)
  applies_to?: AxisAppliesTo | null;

  /** A new line must hold a value on it; absent leaves it unchanged. */
  @IsOptional()
  @IsBoolean()
  required?: boolean;

  /** Anyone who may modify a line adds a value from the line or the budget file; absent leaves it unchanged. */
  @IsOptional()
  @IsBoolean()
  open_values?: boolean;
}

/** The order of the dimensions; the service checks the ids (they must be the tenant's dimensions). */
export class AnalyticsAxisReorderDto {
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  axis_ids!: string[];
}

export class AnalyticsCategoryCreateDto extends StatusLifecycleDto {
  @IsOptional()
  @IsUUID()
  axis_id?: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  /** OPEX lines only, CAPEX lines only; null clears it (both), absent leaves it unchanged. */
  @IsOptional()
  @IsIn(AXIS_APPLIES_TO)
  applies_to?: AxisAppliesTo | null;
}

/**
 * The line picker's value (`POST /analytics-categories/from-line`): a dimension with open values,
 * the name, and the line it goes on, or the place of a line being created.
 */
export class AnalyticsCategoryFromLineDto {
  @IsUUID()
  axis_id!: string;

  @IsString()
  name!: string;

  @IsOptional()
  @IsUUID()
  line_id?: string | null;

  @IsOptional()
  @IsUUID()
  paying_company_id?: string | null;

  @IsOptional()
  @IsUUID()
  cost_center_id?: string | null;
}

export class AnalyticsCategoryUpdateDto extends StatusLifecycleDto {
  @IsOptional()
  @IsUUID()
  axis_id?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  /** OPEX lines only, CAPEX lines only; null clears it (both), absent leaves it unchanged. */
  @IsOptional()
  @IsIn(AXIS_APPLIES_TO)
  applies_to?: AxisAppliesTo | null;
}

/** The order of a dimension's values; the service checks the ids (they must be values of `axis_id`). */
export class AnalyticsCategoryReorderDto {
  @IsString()
  axis_id!: string;

  @IsArray()
  @ArrayMaxSize(10000)
  @IsString({ each: true })
  value_ids!: string[];
}

export class AnalyticsCategoryBulkDeleteDto {
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID(undefined, { each: true })
  ids!: string[];

  /** Deletes the values in use too: the lines lose them. */
  @IsOptional()
  @IsBoolean()
  force?: boolean;
}

/** The recommended dimensions to add (`recommended-dimensions.seed.ts`) and the language of their names. */
export class AnalyticsRecommendedDimensionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(RECOMMENDED_DIMENSION_KEYS.length)
  @IsIn(RECOMMENDED_DIMENSION_KEYS, { each: true })
  codes!: RecommendedDimensionKey[];

  @IsIn(SEED_LANGUAGES)
  language!: SeedLanguage;
}

/** A field the dimension fills: Run or build, or another dimension (`target_axis_id`). The rules are the service's. */
export class AnalyticsLinkedFieldCreateDto {
  @IsIn(['run_build', 'dimension'])
  field!: 'run_build' | 'dimension';

  @IsOptional()
  @IsUUID()
  target_axis_id?: string;
}

/** A value's linked value for one field: `run_build` for Run or build, `target_category_id` for a dimension. */
export class AnalyticsLinkedValueDto {
  @IsOptional()
  @IsIn(['run', 'build'])
  run_build?: 'run' | 'build';

  @IsOptional()
  @IsUUID()
  target_category_id?: string;
}
