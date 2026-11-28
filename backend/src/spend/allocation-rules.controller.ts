import { Controller, Get, Patch, Delete, Query, Body, Req, UseGuards } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { AllocationRuleResolution, AllocationRulesService, withoutCompanyNames } from './allocation-rules.service';
import { ReservedToUnscopedDataAccess } from '../data-access/reserved-operations';
import { PermissionsService } from '../permissions/permissions.service';
import { hasLevel } from '../common/relations/relations-access';

@UseGuards(JwtAuthGuard)
@Controller('allocation-rules')
export class AllocationRulesController {
  constructor(
    private readonly svc: AllocationRulesService,
    private readonly perms: PermissionsService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Whether the caller reads the companies. The writes went through the permission guard, which
   * loaded the caller's permissions; the open read did not, and reads them from the roles.
   */
  private async readsCompanies(req: any): Promise<boolean> {
    if (req?.isAdmin === true) return true;
    if (req?.permissions) return hasLevel(req, 'companies', 'reader');
    const userId = String(req?.user?.sub || '').trim();
    const tenantId = req?.tenant?.id ?? null;
    if (!userId || !tenantId) return false;
    const manager = req?.queryRunner?.manager ?? this.dataSource.manager;
    const rows: Array<{ role_id: string; role_name: string | null }> = await manager.query(
      `SELECT DISTINCT r.id::text AS role_id, LOWER(TRIM(r.role_name)) AS role_name
         FROM (
           SELECT u.role_id FROM users u WHERE u.id = $1 AND u.tenant_id = $2::uuid AND u.status = 'enabled'
           UNION
           SELECT ur.role_id FROM user_roles ur JOIN users u ON u.id = ur.user_id AND u.tenant_id = ur.tenant_id AND u.status = 'enabled'
            WHERE ur.user_id = $1 AND ur.tenant_id = $2::uuid
         ) assigned_roles
         JOIN roles r ON r.id = assigned_roles.role_id
        WHERE r.tenant_id = $2::uuid`,
      [userId, tenantId],
    );
    if (rows.some((row) => row.role_name === 'administrator')) return true;
    const roleIds = rows.map((row) => row.role_id).filter(Boolean);
    if (roleIds.length === 0) return false;
    const effective = await this.perms.listForRoles(roleIds, { manager });
    return hasLevel({ permissions: Object.fromEntries(effective) }, 'companies', 'reader');
  }

  /** A company is named only to who reads the companies (`withoutCompanyNames`). */
  private async present(req: any, resolution: AllocationRuleResolution): Promise<AllocationRuleResolution> {
    return (await this.readsCompanies(req)) ? resolution : withoutCompanyNames(resolution);
  }

  /**
   * Readable by every authenticated member of the tenant, not just `budget_ops` readers:
   * the effective default drives the allocation percentages shown on their own OPEX and
   * CAPEX items, and hiding it made every non-admin see a wrong "Headcount (default)"
   * label. It exposes no sensitive data (the global standard row plus this tenant's own
   * setting). Writes below stay restricted to `budget_ops:admin`. A company is named only to who
   * reads the companies.
   */
  @Get('active')
  async getActive(@Query('year') yearRaw: string, @Req() req: any) {
    return this.present(req, await this.svc.resolve(req?.tenant?.id ?? null, Number(yearRaw), {
      manager: req?.queryRunner?.manager,
    }));
  }

  /**
   * Body: `{ mode?: 'auto' | 'manual_company', method, company_ids? }`. A person who does not read the
   * companies never receives the selection: a manual mode saved without `company_ids` keeps the
   * selection in place.
   */
  @ReservedToUnscopedDataAccess()
  @Patch('active')
  @UseGuards(PermissionGuard)
  @RequireLevel('budget_ops', 'admin')
  async setActive(@Query('year') yearRaw: string, @Body() body: any, @Req() req: any) {
    const tenantId = req?.tenant?.id ?? null;
    const opts = { manager: req?.queryRunner?.manager };
    const readsCompanies = await this.readsCompanies(req);
    let input = body ?? {};
    if (!readsCompanies && input.mode === 'manual_company' && input.company_ids === undefined) {
      const stored = await this.svc.resolve(tenantId, Number(yearRaw), opts);
      input = { ...input, company_ids: stored.mode === 'manual_company' ? stored.company_ids ?? [] : [] };
    }
    const saved = await this.svc.setTenantMethod(tenantId, Number(yearRaw), input, req.user?.sub ?? null, opts);
    return readsCompanies ? saved : withoutCompanyNames(saved);
  }

  @ReservedToUnscopedDataAccess()
  @Delete('active')
  @UseGuards(PermissionGuard)
  @RequireLevel('budget_ops', 'admin')
  async clearActive(@Query('year') yearRaw: string, @Req() req: any) {
    return this.present(req, await this.svc.clearTenantMethod(
      req?.tenant?.id ?? null,
      Number(yearRaw),
      req.user?.sub ?? null,
      { manager: req?.queryRunner?.manager },
    ));
  }
}
