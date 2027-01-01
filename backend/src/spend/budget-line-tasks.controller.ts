import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { creationContextOf, withCreationToken } from '../common/creation/creation-routes';
import { resolveBudgetLine, resolveBudgetLineForWrite } from '../common/resolve-item-id';
import { RecordTasksRoute, recordTasksScope } from '../tasks/record-tasks-access';
import { TasksUnifiedService } from '../tasks/tasks-unified.service';

/**
 * The tasks of a budget line of either nature (`/budget-lines/:id/tasks`), the line named by its
 * UUID or a reference (`BL-n`, `OPX-n`, `CPX-n`): the same service and rights as
 * `/spend-items/:id/tasks` (`record-tasks-access.ts`).
 */
@UseGuards(JwtAuthGuard)
@Controller('budget-lines/:id/tasks')
export class BudgetLineTasksController {
  constructor(private readonly unified: TasksUnifiedService) {}

  /** `write`: the reference by the rule of the writes (`CPX-n` the old number only), else of the reads. */
  /** The task target of a line of either nature: `spend_item`. */
  private async target(ref: string, req: any, write = false): Promise<{ type: 'spend_item'; id: string }> {
    const manager = req?.queryRunner?.manager as EntityManager;
    const line = write ? await resolveBudgetLineForWrite(ref, manager) : await resolveBudgetLine(ref, manager);
    return { type: 'spend_item', id: line.id };
  }

  @RecordTasksRoute('spend_item', 'read')
  @Get()
  async list(@Param('id') ref: string, @Req() req: any) {
    const manager = req?.queryRunner?.manager as EntityManager;
    return this.unified.listForTarget(await this.target(ref, req), { manager, tenantId: req?.tenant?.id, accessScope: await recordTasksScope(req, 'read') });
  }

  @RecordTasksRoute('spend_item', 'write')
  @Post()
  async create(@Param('id') ref: string, @Body() body: any, @Req() req: any) {
    const manager = req?.queryRunner?.manager as EntityManager;
    const created = await this.unified.createForTarget({ ...(await this.target(ref, req, true)), payload: body }, req.user?.sub ?? null, { manager, tenantId: req?.tenant?.id });
    // The token of "Cancel" of a task being created (`tasks/task-creation.ts`).
    return withCreationToken('tasks', created, creationContextOf(req));
  }

  // PATCH expects body.id of the task to update
  @RecordTasksRoute('spend_item', 'write')
  @Patch()
  async update(@Param('id') ref: string, @Body() body: any, @Req() req: any) {
    const manager = req?.queryRunner?.manager as EntityManager;
    return this.unified.updateForTarget({ ...(await this.target(ref, req, true)), payload: body }, req.user?.sub ?? null, {
      manager, tenantId: req?.tenant?.id ?? '', accessScope: await recordTasksScope(req, 'write'),
    });
  }
}
