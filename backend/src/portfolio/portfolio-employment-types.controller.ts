import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireAnyLevel, RequireLevel } from '../auth/require-level.decorator';
import { PortfolioEmploymentTypesService } from './portfolio-employment-types.service';

/** The contract types are read by the portfolio pages and by the portfolio settings page. */
const CONTRACT_TYPE_READERS = [
  { resource: 'portfolio_requests', level: 'reader' as const },
  { resource: 'portfolio_settings', level: 'reader' as const },
];

@UseGuards(JwtAuthGuard)
@Controller('portfolio/employment-types')
export class PortfolioEmploymentTypesController {
  constructor(private readonly svc: PortfolioEmploymentTypesService) {}

  @UseGuards(PermissionGuard)
  @RequireAnyLevel(CONTRACT_TYPE_READERS)
  @Get()
  list(@Req() req: any) {
    const tenantId = req?.tenant?.id ?? '';
    return this.svc.list(tenantId, { manager: req?.queryRunner?.manager });
  }

  /** The check before a delete: the contract types of `ids` it would refuse, and why. Nothing is written. */
  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_settings', 'admin')
  @Post('delete-check')
  deleteCheck(@Body() body: { ids?: unknown }, @Req() req: any) {
    const tenantId = req?.tenant?.id ?? '';
    return this.svc.deleteCheck(Array.isArray(body?.ids) ? body.ids : [], tenantId, { manager: req?.queryRunner?.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireAnyLevel(CONTRACT_TYPE_READERS)
  @Get(':id')
  get(@Param('id') id: string, @Req() req: any) {
    const tenantId = req?.tenant?.id ?? '';
    return this.svc.get(id, tenantId, { manager: req?.queryRunner?.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_settings', 'admin')
  @Post()
  create(
    @Body() body: { name: string; is_active?: boolean; display_order?: number },
    @Req() req: any,
  ) {
    const tenantId = req?.tenant?.id ?? '';
    return this.svc.create(tenantId, body, { manager: req?.queryRunner?.manager, userId: req?.user?.sub ?? null });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_settings', 'admin')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: { name?: string; is_active?: boolean; display_order?: number },
    @Req() req: any,
  ) {
    const tenantId = req?.tenant?.id ?? '';
    return this.svc.update(id, tenantId, body, { manager: req?.queryRunner?.manager, userId: req?.user?.sub ?? null });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_settings', 'admin')
  @Delete(':id')
  delete(@Param('id') id: string, @Req() req: any) {
    const tenantId = req?.tenant?.id ?? '';
    return this.svc.delete(id, tenantId, { manager: req?.queryRunner?.manager, userId: req?.user?.sub ?? null });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('portfolio_settings', 'admin')
  @Post('seed-defaults')
  seedDefaults(@Req() req: any) {
    const tenantId = req?.tenant?.id ?? '';
    return this.svc.seedDefaults(tenantId, req?.queryRunner?.manager, req?.user?.sub ?? null);
  }
}
