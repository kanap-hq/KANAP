import { Body, Controller, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { moduleRightRequired } from '../auth/module-right-required';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { hasLevel } from '../common/relations/relations-access';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { incidentViewerFromContext } from '../incidents/incident-visibility';
import { SoftwareTypeChangeService, type TypeChangeBody, type TypeChangeOpts } from './software-type-change.service';
import { requireManager } from './technology-rows';

/**
 * Changing what a software is: a technology, a utility or an application. Every way needs
 * `infrastructure:member` (the guard); making an application also needs `applications:member`, and
 * turning one into something else, which deletes it, `applications:admin`.
 */
@UseGuards(JwtAuthGuard)
@Controller('software-types')
export class SoftwareTypeChangeController {
  constructor(private readonly svc: SoftwareTypeChangeService) {}

  private opts(body: TypeChangeBody, ctx: TenantRequest): TypeChangeOpts {
    const from = Array.isArray(body?.items) && body.items.some((item) => item?.kind === 'application');
    if (from && !hasLevel(ctx, 'applications', 'admin')) throw moduleRightRequired('applications', 'admin', 'You cannot delete applications.');
    if (body?.to === 'application' && !hasLevel(ctx, 'applications', 'member')) throw moduleRightRequired('applications', 'member', 'You cannot create applications.');
    const reads = (resource: string) => hasLevel(ctx, resource, 'reader');
    return {
      manager: requireManager(ctx.manager),
      tenantId: ctx.tenantId,
      userId: ctx.userId || null,
      access: { contracts: reads('contracts'), budget_lines: reads('budget'), projects: reads('portfolio_projects'), incidents: reads('incidents') },
      incidentViewer: incidentViewerFromContext(ctx),
      mayDeleteApplications: hasLevel(ctx, 'applications', 'admin'),
    };
  }

  /**
   * What each record keeps, hides, moves, loses and still needs, and its refusals. Nothing is written.
   * A count of a module the caller cannot read is `null`; incidents follow the confidentiality rule.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'member')
  @HttpCode(200)
  @Post('preview')
  async preview(@Body() body: TypeChangeBody, @Tenant() ctx: TenantRequest) {
    return this.svc.preview(body, this.opts(body, ctx));
  }

  /**
   * Change them. The request transaction commits after the handler: the files are settled once the
   * answer has gone out, by its status (a failed commit answers an error). An answer that never
   * finishes (client gone) leaves both copies to the storage cleanup.
   */
  @UseGuards(PermissionGuard)
  @RequireLevel('infrastructure', 'member')
  @HttpCode(200)
  @Post('change')
  async change(@Body() body: TypeChangeBody, @Tenant() ctx: TenantRequest, @Res({ passthrough: true }) res: Response) {
    const { files, ...result } = await this.svc.change(body, this.opts(body, ctx));
    res.once('finish', () => {
      void this.svc.settleFiles(files, res.statusCode < 400);
    });
    return result;
  }
}
