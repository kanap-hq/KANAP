import { ImportRoute } from '../audit/security-events';
import { exportListQuery } from '../common/pagination';
import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors, ParseUUIDPipe } from '@nestjs/common';
import { DepartmentsService } from './departments.service';
import { DepartmentsDeleteService } from './departments-delete.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { csvImportMulterOptions } from '../common/upload';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireAnyLevel, RequireLevel } from '../auth/require-level.decorator';
import { ORGANISATION_LOOKUP_READERS } from '../common/lookup/lookup-requirements';
import { lookupDepartments } from '../common/lookup/reference-lookups';
import { DepartmentUpsertDto } from './dto/department.dto';
import { Tenant, TenantRequest } from '../common/decorators';
import { LongRunningRequest, BULK_WRITE_TIMEOUTS } from '../common/request-db-timeouts';
import { EntityManager } from 'typeorm';
import { languageOf, parseDateOrder, parseDecimalMark } from '../common/csv-sheet';
import { ReservedToUnscopedDataAccess } from '../data-access/reserved-operations';
import { csvCallerAccess } from '../common/csv/csv-field.types';
import { csvExportFormat } from '../common/csv/csv-export.service';
import { csvExportBody } from '../common/csv/send-csv-export';
import { cancelCreation, readCreationChanges, withCreationToken } from '../common/creation/creation-routes';
import { resolveToUuid } from '../common/resolve-item-id';

@UseGuards(JwtAuthGuard)
@Controller('departments')
export class DepartmentsController {
  constructor(
    private readonly svc: DepartmentsService,
    private readonly deleteSvc: DepartmentsDeleteService,
  ) {}

  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'reader')
  @Get()
  list(@Query() query: any, @Tenant() ctx: TenantRequest) { return this.svc.list(query, { manager: ctx.manager }); }

  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'reader')
  @Get('ids')
  listIds(@Query() query: any, @Tenant() ctx: TenantRequest) {
    return this.svc.listIds(query, { manager: ctx.manager });
  }

  @UseGuards(PermissionGuard)
  @RequireAnyLevel(ORGANISATION_LOOKUP_READERS)
  @Get('lookup')
  lookup(@Query() query: any, @Tenant() ctx: TenantRequest) {
    return lookupDepartments({ manager: ctx.manager, tenantId: ctx.tenantId }, query);
  }

  @UseGuards(PermissionGuard)
  @RequireAnyLevel(ORGANISATION_LOOKUP_READERS)
  @Get('lookup/:id')
  lookupById(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.svc.lookupById(id, { manager: ctx.manager });
  }

  // Export route before :id to avoid collisions
  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'admin')
  @Get('export')
  async export(
    @Query('scope') scope: 'template' | 'data' = 'data',
    @Query('language') languageRaw: string | undefined,
    @Query() query: any,
    @Res() res: Response,
    @Tenant() ctx: TenantRequest,
  ) {
    const language = await languageOf(ctx.manager as EntityManager, ctx.tenantId, ctx.userId ?? null, languageRaw);
    const format = csvExportFormat(query?.format, scope);
    const file = await this.svc.exportCsv(scope, { manager: ctx.manager, language, listQuery: exportListQuery(query), format });
    res.send(await csvExportBody(res, file));
  }

  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'reader')
  @Get(':id')
  async get(@Param('id') idOrRef: string, @Tenant() ctx: TenantRequest) {
    return this.svc.get(await resolveToUuid(idOrRef, 'department', ctx.manager as EntityManager), { manager: ctx.manager });
  }

  @ReservedToUnscopedDataAccess()
  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'member')
  @Post()
  async create(@Body() body: DepartmentUpsertDto, @Tenant() ctx: TenantRequest) {
    return withCreationToken('departments', await this.svc.create(body, ctx.userId || undefined, { manager: ctx.manager }), ctx);
  }

  // Before Cancel of the department being created: what was written on it since (common/creation).
  @ReservedToUnscopedDataAccess()
  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'member')
  @Get(':id/creation')
  creationChanges(@Param('id', new ParseUUIDPipe()) id: string, @Query('token') token: string, @Tenant() ctx: TenantRequest) {
    return readCreationChanges('departments', id, token, ctx);
  }

  // Cancel: the creator deletes the department they just created, with its token, without the delete right.
  @ReservedToUnscopedDataAccess()
  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'member')
  @Delete(':id/creation')
  cancelCreation(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: { token?: string }, @Tenant() ctx: TenantRequest) {
    return cancelCreation('departments', id, body?.token, ctx, () => this.deleteSvc.delete(id, { manager: ctx.manager, userId: ctx.userId || null }));
  }

  @ReservedToUnscopedDataAccess()
  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'member')
  @Patch(':id')
  async update(@Param('id') idOrRef: string, @Body() body: DepartmentUpsertDto, @Tenant() ctx: TenantRequest) {
    return this.svc.update(await resolveToUuid(idOrRef, 'department', ctx.manager as EntityManager), body, ctx.userId || undefined, { manager: ctx.manager });
  }

  @ReservedToUnscopedDataAccess()
  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'admin')
  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @ImportRoute('departments')
  @Post('import')
  @UseInterceptors(FileInterceptor('file', csvImportMulterOptions))
  async import(
    @UploadedFile() file: Express.Multer.File,
    @Query('dryRun') dryRunRaw: string,
    @Query('language') languageRaw: string | undefined,
    @Query('dateOrder') dateOrderRaw: string | undefined,
    @Query('decimalMark') decimalMarkRaw: string | undefined,
    @Tenant() ctx: TenantRequest,
  ) {
    const dryRun = String(dryRunRaw ?? 'true').toLowerCase() !== 'false';
    const language = await languageOf(ctx.manager as EntityManager, ctx.tenantId, ctx.userId ?? null, languageRaw);
    return this.svc.importCsv(
      {
        file,
        dryRun,
        userId: ctx.userId || null,
        language,
        dateOrder: parseDateOrder(dateOrderRaw),
        decimalMark: parseDecimalMark(decimalMarkRaw),
        access: csvCallerAccess(ctx),
        // The clearing rule of every import (D21 of 26.11.9): a blank cell keeps, `-` clears.
        mode: 'enrich',
      },
      { manager: ctx.manager },
    );
  }

  // What a delete of `ids` would refuse, asked before the confirmation.
  @ReservedToUnscopedDataAccess()
  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'admin')
  @Post('delete-check')
  deleteCheck(@Body() body: { ids?: unknown }, @Tenant() ctx: TenantRequest) {
    return this.deleteSvc.deleteCheck(Array.isArray(body?.ids) ? body.ids : [], { manager: ctx.manager });
  }

  @ReservedToUnscopedDataAccess()
  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'admin')
  @Delete('bulk')
  bulkDelete(@Body() body: { ids: string[] }, @Tenant() ctx: TenantRequest) {
    return this.deleteSvc.bulkDelete(body.ids, ctx.userId || null, { manager: ctx.manager });
  }

  @ReservedToUnscopedDataAccess()
  @UseGuards(PermissionGuard)
  @RequireLevel('departments', 'admin')
  @Delete(':id')
  async delete(@Param('id') idOrRef: string, @Tenant() ctx: TenantRequest) {
    return this.deleteSvc.delete(await resolveToUuid(idOrRef, 'department', ctx.manager as EntityManager), { manager: ctx.manager, userId: ctx.userId || null });
  }
}
