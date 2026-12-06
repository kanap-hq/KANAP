import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { creationContextOf, withCreationToken } from '../common/creation/creation-routes';
import { resolveBudgetLine } from '../common/resolve-item-id';
import { TasksUnifiedService } from '../tasks/tasks-unified.service';
import type { BudgetNature } from './budget-nature';

/** The task target of a line of each nature: the tasks of a CAPEX line keep the label `capex_item`. */
const TASK_TARGET: Record<BudgetNature, 'spend_item' | 'capex_item'> = { opex: 'spend_item', capex: 'capex_item' };

/**
 * The tasks of a budget line of either nature (`/budget-lines/:id/tasks`), the line named by its
 * UUID or a reference (`BL-n`, `OPX-n`, `CPX-n`): the same service and levels as
 * `/spend-items/:id/tasks` and its CAPEX alias.
 */
@UseGuards(JwtAuthGuard)
@Controller('budget-lines/:id/tasks')
export class BudgetLineTasksController {
  constructor(private readonly unified: TasksUnifiedService) {}

  private async target(ref: string, req: any): Promise<{ type: 'spend_item' | 'capex_item'; id: string }> {
    const line = await resolveBudgetLine(ref, req?.queryRunner?.manager as EntityManager);
    return { type: TASK_TARGET[line.nature], id: line.id };
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('tasks', 'reader')
  @Get()
  async list(@Param('id') ref: string, @Req() req: any) {
    const manager = req?.queryRunner?.manager as EntityManager;
    return this.unified.listForTarget(await this.target(ref, req), { manager });
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('tasks', 'member')
  @Post()
  async create(@Param('id') ref: string, @Body() body: any, @Req() req: any) {
    const manager = req?.queryRunner?.manager as EntityManager;
    const created = await this.unified.createForTarget({ ...(await this.target(ref, req)), payload: body }, req.user?.sub ?? null, { manager, tenantId: req?.tenant?.id });
    // The token of "Cancel" of a task being created (`tasks/task-creation.ts`).
    return withCreationToken('tasks', created, creationContextOf(req));
  }

  // PATCH expects body.id of the task to update
  @UseGuards(PermissionGuard)
  @RequireLevel('tasks', 'member')
  @Patch()
  async update(@Param('id') ref: string, @Body() body: any, @Req() req: any) {
    const manager = req?.queryRunner?.manager as EntityManager;
    return this.unified.updateForTarget({ ...(await this.target(ref, req)), payload: body }, req.user?.sub ?? null, { manager, tenantId: req?.tenant?.id ?? '' });
  }
}
