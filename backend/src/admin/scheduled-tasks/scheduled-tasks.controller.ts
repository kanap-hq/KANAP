import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Tenant, TenantRequest } from '../../common/decorators';
import { ReservedToUnscopedDataAccess } from '../../data-access/reserved-operations';
import { InstallationAdminGuard } from '../../installation/installation-admin.guard';
import { ScheduledTasksService } from './scheduled-tasks.service';

@ReservedToUnscopedDataAccess()
@Controller('admin/scheduled-tasks')
@UseGuards(JwtAuthGuard, InstallationAdminGuard)
export class ScheduledTasksController {
  constructor(private readonly service: ScheduledTasksService) {}

  @Get()
  async list() {
    return this.service.listTasks();
  }

  @Patch(':name')
  async update(
    @Param('name') name: string,
    @Body() body: { cron_expression?: string; enabled?: boolean },
    @Tenant() ctx: TenantRequest,
  ) {
    // The request's transaction (TenantInitGuard) carries the save and its audit entry.
    if (!ctx.manager) throw new Error('scheduled tasks: the request has no transaction');
    return this.service.updateTask(name, body, { manager: ctx.manager, userId: ctx.userId || null });
  }

  @Get(':name/runs')
  async runs(
    @Param('name') name: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.getTaskRuns(name, page ? parseInt(page, 10) : 1, limit ? parseInt(limit, 10) : 20);
  }

  @Post(':name/trigger')
  async trigger(@Param('name') name: string) {
    await this.service.triggerTask(name);
    return { message: `Task '${name}' triggered` };
  }
}
