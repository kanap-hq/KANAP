import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { resolveBudgetLine, resolveBudgetLineForWrite } from '../common/resolve-item-id';
import { assertLinkedModuleRead, linkedReadsFromContext } from '../common/relations/linked-reads';
import { ContractsService } from './contracts.service';

/**
 * The contracts of a budget line of either nature (`/budget-lines/:id/contracts`), the line named
 * by its UUID or a reference (`BL-n`, `OPX-n`, `CPX-n`): the same service and levels as
 * `/spend-items/:id/contracts`.
 */
@UseGuards(JwtAuthGuard)
@Controller('budget-lines/:id/contracts')
export class BudgetLineContractsController {
  constructor(private readonly svc: ContractsService) {}

  /** The line `ref` names, of either nature, under the person's access (404 otherwise); a write by the rule of the writes. */
  private resolveLine(ref: string, req: any, write = false) {
    const manager = req?.queryRunner?.manager as EntityManager;
    return write ? resolveBudgetLineForWrite(ref, manager) : resolveBudgetLine(ref, manager);
  }

  /** The line's contracts, or `{ items: null }` for a person who does not read the contracts. */
  @Get()
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'reader')
  async list(@Param('id') ref: string, @Req() req: any) {
    const manager = req?.queryRunner?.manager as EntityManager;
    const line = await this.resolveLine(ref, req);
    if (!linkedReadsFromContext(req).contracts) return { items: null };
    return line.nature === 'capex'
      ? this.svc.listContractsForCapexItem(line.id, { manager })
      : this.svc.listContractsForSpendItem(line.id, { manager });
  }

  @Post('bulk-replace')
  @UseGuards(PermissionGuard)
  @RequireLevel('budget', 'member')
  async bulkReplace(@Param('id') ref: string, @Body() body: { contract_ids: string[] }, @Req() req: any) {
    assertLinkedModuleRead(req, 'contracts');
    const manager = req?.queryRunner?.manager as EntityManager;
    const line = await this.resolveLine(ref, req, true);
    const ids = body?.contract_ids ?? [];
    return line.nature === 'capex'
      ? this.svc.bulkReplaceContractsForCapexItem(line.id, ids, { manager })
      : this.svc.bulkReplaceContractsForSpendItem(line.id, ids, { manager });
  }
}
