import { Body, Controller, Delete, Get, Param, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { Tenant, type TenantRequest } from '../common/decorators/tenant.decorator';
import { PortfolioCostRatesService } from './portfolio-cost-rates.service';

/**
 * The daily rates of the portfolio costs: payroll data. Read person by person from
 * `portfolio_costs:contributor` (the level the screen names "Detailed reader"); written by
 * `portfolio_costs:admin`. A reader of the costs sees the totals by contract type, never a rate.
 */
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('portfolio/cost-rates')
export class PortfolioCostRatesController {
  constructor(private readonly svc: PortfolioCostRatesService) {}

  @RequireLevel('portfolio_costs', 'contributor')
  @Get()
  list(@Tenant() ctx: TenantRequest) {
    return this.svc.list(ctx.tenantId, requestManager(ctx));
  }

  /** Sets a contract type's daily rate (`{ daily_rate }`, 0 included). */
  @RequireLevel('portfolio_costs', 'admin')
  @Put('employment-types/:id')
  setEmploymentTypeRate(@Param('id') id: string, @Body() body: unknown, @Tenant() ctx: TenantRequest) {
    return this.svc.setEmploymentTypeRate(ctx.tenantId, id, body, { manager: requestManager(ctx), userId: ctx.userId ?? null });
  }

  /** Clears a contract type's daily rate: its contributors without a rate of their own are no longer valued. */
  @RequireLevel('portfolio_costs', 'admin')
  @Delete('employment-types/:id')
  clearEmploymentTypeRate(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.clearEmploymentTypeRate(ctx.tenantId, id, { manager: requestManager(ctx), userId: ctx.userId ?? null });
  }

  /** Sets a contributor's own daily rate (`{ daily_rate }`, 0 included: their days are not valued). */
  @RequireLevel('portfolio_costs', 'admin')
  @Put('contributors/:id')
  setContributorRate(@Param('id') id: string, @Body() body: unknown, @Tenant() ctx: TenantRequest) {
    return this.svc.setContributorRate(ctx.tenantId, id, body, { manager: requestManager(ctx), userId: ctx.userId ?? null });
  }

  /** Clears a contributor's own rate: they take their contract type's rate again. */
  @RequireLevel('portfolio_costs', 'admin')
  @Delete('contributors/:id')
  clearContributorRate(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.clearContributorRate(ctx.tenantId, id, { manager: requestManager(ctx), userId: ctx.userId ?? null });
  }
}

function requestManager(ctx: TenantRequest) {
  if (!ctx.manager) throw new Error('The portfolio cost rates need the request transaction.');
  return ctx.manager;
}
