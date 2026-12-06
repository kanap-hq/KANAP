import { Controller, Get, NotFoundException, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { listProcessPortfolioItems, type RelationLinkTable } from '../common/relations/related-objects';
import { hasLevel } from '../technologies/technologies.controller';
import { UUID_RE, requireManager } from '../technologies/technology-rows';

/**
 * The requests and the projects a business process carries (`GET /business-processes/:id/portfolio`,
 * lot N3): a process shows what it carries and what its sub-processes carry, at every level. Each
 * side is null for a caller who cannot read that module, and a Business Contributor sees only the
 * records they take part in. Declared before the controller that holds `:id`.
 *
 * The links are written on the request and the project side (their Relations tabs): this route only
 * reads them.
 */
@UseGuards(JwtAuthGuard)
@Controller('business-processes')
export class BusinessProcessPortfolioController {
  /** The process's requests (`portfolio_request_business_processes`) and projects. */
  private static readonly REQUESTS: RelationLinkTable & { target: string } = {
    links: 'portfolio_request_business_processes', owner: 'request_id', target: 'business_process_id',
  };
  private static readonly PROJECTS: RelationLinkTable & { target: string } = {
    links: 'portfolio_project_business_processes', owner: 'project_id', target: 'business_process_id',
  };

  private async processId(ctx: TenantRequest, raw: string): Promise<string> {
    const id = String(raw || '').trim().toLowerCase();
    const rows: Array<{ id: string }> = UUID_RE.test(id)
      ? await requireManager(ctx.manager).query(`SELECT id FROM business_processes WHERE tenant_id = $1 AND id = $2`, [ctx.tenantId, id])
      : [];
    if (!rows[0]) throw new NotFoundException('Business process not found');
    return rows[0].id;
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('business_processes', 'reader')
  @Get(':id/portfolio')
  async portfolio(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    const process = await this.processId(ctx, id);
    const manager = requireManager(ctx.manager);
    const who = { manager, userId: ctx.userId, tenantId: ctx.tenantId, isAdmin: ctx.isAdmin };
    // One query after the other: the connection of the request runs them in turn.
    const requests = hasLevel(ctx, 'portfolio_requests', 'reader')
      ? await listProcessPortfolioItems(manager, BusinessProcessPortfolioController.REQUESTS, 'portfolio_requests', ctx.tenantId, process,
        await resolveBusinessContributorScopeForUser(who, 'portfolio_requests', 'reader'))
      : null;
    const projects = hasLevel(ctx, 'portfolio_projects', 'reader')
      ? await listProcessPortfolioItems(manager, BusinessProcessPortfolioController.PROJECTS, 'portfolio_projects', ctx.tenantId, process,
        await resolveBusinessContributorScopeForUser(who, 'portfolio_projects', 'reader'))
      : null;
    return { requests, projects };
  }
}