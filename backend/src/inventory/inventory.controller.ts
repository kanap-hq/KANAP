import { BadRequestException, Body, Controller, Get, Param, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { recordImport } from '../audit/import-events.interceptor';
import { ImportRoute } from '../audit/security-events';
import { resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { ENVIRONMENTS } from '../assets/services/assets-base.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { RequireLevel } from '../auth/require-level.decorator';
import { csvExportFormat } from '../common/csv/csv-export.service';
import { csvExportBody } from '../common/csv/send-csv-export';
import { languageOf } from '../common/csv-sheet';
import { Tenant, TenantRequest } from '../common/decorators/tenant.decorator';
import { hasLevel } from '../common/relations/relations-access';
import { BULK_WRITE_TIMEOUTS, LongRunningRequest } from '../common/request-db-timeouts';
import { analyzeAfterLargeImport } from '../spend/budget-import-statistics';
import { requireManager, UUID_RE } from '../technologies/technology-rows';
import { GlpiInventoryConfigService } from './glpi/glpi-inventory-config.service';
import { GlpiInventoryService } from './glpi/glpi-inventory.service';
import { ANSWERS_MAX, DIFFERENCE_ANSWERS, DIFFERENCE_KEY, type DeploymentChoice, type DifferenceAnswer } from './difference-answers';
import { InventoryApplyService, type ApplyScope } from './inventory-apply.service';
import { applicationRights, type ApplicationRights } from './inventory-applications';
import { inventoryFileMulterOptions, InventoryFileService } from './inventory-file.service';
import { InventoryKadService } from './inventory-kad.service';
import { InventoryListsService, nameApplications, showDifferences } from './inventory-lists.service';
import { INVENTORY_TABLES } from './inventory-statement';
import { INVENTORY_SOURCES, type InventoryOpts, type InventorySource } from './inventory.types';

/** Who asks, in their request's transaction. */
const optsOf = (ctx: TenantRequest): InventoryOpts => ({ manager: requireManager(ctx.manager), tenantId: ctx.tenantId, userId: ctx.userId || null });

/** The applications the person reads, a Business Contributor's own only, and whether they may write their servers. */
export async function rightsOf(ctx: TenantRequest): Promise<ApplicationRights> {
  const manager = requireManager(ctx.manager);
  const access = hasLevel(ctx, 'applications', 'reader')
    ? { scope: await resolveBusinessContributorScopeForUser({ manager, userId: ctx.userId, tenantId: ctx.tenantId, isAdmin: ctx.isAdmin }, 'applications', 'reader') }
    : null;
  return applicationRights(manager, ctx.tenantId, access, hasLevel(ctx, 'applications', 'member'), hasLevel(ctx, 'companies', 'reader'));
}

function scopeOf(body: Record<string, unknown> | undefined): ApplyScope {
  const ids = (value: unknown, field: string): string[] | undefined => {
    if (value == null) return undefined;
    if (!Array.isArray(value) || value.length === 0 || value.length > 5000 || !value.every((id) => UUID_RE.test(String(id)))) throw new BadRequestException(`${field} must be a list of identifiers.`);
    return Array.from(new Set(value.map(String)));
  };
  return { software_ids: ids(body?.software_ids, 'software_ids'), server_ids: ids(body?.server_ids, 'server_ids'), source: sourceOf(body?.source) };
}

function sourceOf(value: unknown): InventorySource | undefined {
  if (value == null || value === '') return undefined;
  if (!INVENTORY_SOURCES.includes(value as InventorySource)) throw new BadRequestException(`source must be one of: ${INVENTORY_SOURCES.join(', ')}.`);
  return value as InventorySource;
}

/** The deployment chosen for each difference: `{ id }`, one of the application's, or `{ environment }`, a new one, with `name` and `company_ids` where others are there. */
function deploymentsOf(value: unknown): Record<string, DeploymentChoice> {
  const refuse = () => new BadRequestException('deployments must be an object: by the `key` of a difference, `{ "id" }` of a deployment, or of a new one `{ "environment" }` or `{ "environment", "name", "company_ids" }`.');
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw refuse();
  return Object.fromEntries(Object.entries(value).map(([key, choice]): [string, DeploymentChoice] => {
    const { id, environment, name, company_ids } = (choice ?? {}) as { id?: unknown; environment?: unknown; name?: unknown; company_ids?: unknown };
    if (id !== undefined && [environment, name, company_ids].every((one) => one === undefined) && UUID_RE.test(String(id))) return [key, { id: String(id).toLowerCase() }];
    if (id !== undefined || !ENVIRONMENTS.some((code) => code === environment)) throw refuse();
    if (name === undefined && company_ids === undefined) return [key, { environment: String(environment) }];
    if (!Array.isArray(company_ids) || company_ids.length > 5000 || !company_ids.every((one) => UUID_RE.test(String(one))) || (name != null && typeof name !== 'string')) throw refuse();
    return [key, { environment: String(environment), name: String(name ?? '').trim() || null, company_ids: Array.from(new Set(company_ids.map((one) => String(one).toLowerCase()))).sort() }];
  }));
}

/**
 * The software inventory (lot V6a of 26.12.5, `doc/api-reference.md`): one screen for every source, a
 * file or GLPI. Its rights are those of the Netbox integration.
 */
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequireLevel('infrastructure', 'admin')
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly lists: InventoryListsService,
    private readonly applying: InventoryApplyService,
    private readonly files: InventoryFileService,
    private readonly kad: InventoryKadService,
    private readonly glpiConfig: GlpiInventoryConfigService,
    private readonly glpi: GlpiInventoryService,
  ) {}

  /** Whether the inventory of GLPI is read, and its last reading. */
  @Get('glpi')
  glpiStatus(@Tenant() ctx: TenantRequest) {
    return this.glpiConfig.view(requireManager(ctx.manager), ctx.tenantId);
  }

  @Put('glpi')
  saveGlpi(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.glpiConfig.save(requireManager(ctx.manager), ctx.tenantId, body, ctx.userId || null);
  }

  /** Reads GLPI in the background: the lists are filled, the records wait for Apply. */
  @Post('glpi/read')
  readGlpi(@Tenant() ctx: TenantRequest) {
    return this.glpi.start(requireManager(ctx.manager), ctx.tenantId, ctx.userId || null);
  }

  @Get('summary')
  async summary(@Tenant() ctx: TenantRequest, @Query('source') source?: string) {
    return this.lists.summary(optsOf(ctx), await rightsOf(ctx), source);
  }

  /** "Let Kad check": the questions he has not looked at yet, once this request has committed. */
  @Post('kad/run')
  async runKad(@Tenant() ctx: TenantRequest) {
    const opts = optsOf(ctx);
    const rights = await rightsOf(ctx);
    return { started: await this.kad.run(opts, () => this.lists.remainingForKad(opts, rights)) };
  }

  @Get('software')
  async software(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.lists.listSoftware(query ?? {}, optsOf(ctx), await rightsOf(ctx));
  }

  @Post('software/decide')
  async decideSoftware(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.lists.decideSoftware(body, optsOf(ctx), await rightsOf(ctx));
  }

  @Post('software/undo')
  async undoSoftware(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.lists.undoSoftware(body, optsOf(ctx), await rightsOf(ctx));
  }

  @Get('software/:id')
  async softwareDetail(@Param('id') id: string, @Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.lists.softwareDetail(id, query ?? {}, optsOf(ctx), await rightsOf(ctx));
  }

  @Get('servers')
  servers(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.lists.listServers(query ?? {}, optsOf(ctx));
  }

  @Post('servers/decide')
  decideServers(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.lists.decideServers(body, optsOf(ctx), hasLevel(ctx, 'locations', 'member'));
  }

  /** Where a source says its servers are, and the site each place is. */
  @Get('places')
  places(@Query('source') source: string | undefined, @Tenant() ctx: TenantRequest) {
    return this.lists.places(source, optsOf(ctx));
  }

  /** The site a place of GLPI is: `{ location_id }`, `{ new_location: { name, hosting_type } }`, created by the next Apply, or null. */
  @Put('glpi/places')
  answerPlace(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.lists.answerPlace(body ?? {}, optsOf(ctx), hasLevel(ctx, 'locations', 'member'));
  }

  @Post('servers/undo')
  undoServers(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.lists.undoServers(body, optsOf(ctx));
  }

  @Get('servers/:id')
  async serverDetail(@Param('id') id: string, @Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.lists.serverDetail(id, query ?? {}, optsOf(ctx), await rightsOf(ctx));
  }

  @Get('differences')
  async differences(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    const rights = await rightsOf(ctx);
    return showDifferences(await this.applying.differences(optsOf(ctx), rights, sourceOf(query?.source)), { ...query, source: undefined }, rights);
  }

  /** `take`: the next Apply writes what the inventory says. `keep`: the record keeps what it has. `null`: a question again. `values`: the `value` of each as it was read, by key. `deployments`: the one to take, by key, where there is one to choose. */
  @Post('differences/answer')
  async answerDifferences(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    const { keys, answer = null, values = {}, deployments = {} } = body ?? {};
    if (!Array.isArray(keys) || keys.length === 0 || keys.length > ANSWERS_MAX || !keys.every((key) => DIFFERENCE_KEY.test(String(key)))) throw new BadRequestException(`keys must be a list of the \`key\` of at most ${ANSWERS_MAX} differences.`);
    if (answer !== null && !(DIFFERENCE_ANSWERS as readonly unknown[]).includes(answer)) throw new BadRequestException(`answer must be one of: ${DIFFERENCE_ANSWERS.join(', ')}, or null.`);
    if (values === null || typeof values !== 'object' || Array.isArray(values)) throw new BadRequestException('values must be an object: the `value` of each difference, by its `key`.');
    return this.applying.answerDifferences(Array.from(new Set(keys.map(String))), answer as DifferenceAnswer | null, optsOf(ctx), await rightsOf(ctx), values as Record<string, unknown>, deploymentsOf(deployments));
  }

  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @Post('preview')
  async preview(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    const rights = await rightsOf(ctx);
    return nameApplications(await this.applying.preview(scopeOf(body), optsOf(ctx), rights), rights);
  }

  /** Everything or nothing: the request's transaction. */
  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @Post('apply')
  async apply(@Body() body: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    const rights = await rightsOf(ctx);
    const digest = typeof body?.digest === 'string' ? body.digest : undefined;
    return nameApplications(await this.applying.apply({ ...scopeOf(body), digest }, optsOf(ctx), rights), rights);
  }

  @Get('reports')
  reports(@Query() query: Record<string, unknown>, @Tenant() ctx: TenantRequest) {
    return this.lists.reports(query ?? {}, optsOf(ctx));
  }

  @Get('reports/:id')
  async report(@Param('id') id: string, @Tenant() ctx: TenantRequest) {
    return this.lists.report(id, optsOf(ctx), await rightsOf(ctx));
  }

  @Get('file/export')
  async template(@Query('language') languageRaw: string | undefined, @Query('format') formatRaw: unknown, @Res() res: Response, @Tenant() ctx: TenantRequest) {
    const language = await languageOf(requireManager(ctx.manager), ctx.tenantId, ctx.userId || null, languageRaw);
    res.send(await csvExportBody(res, this.files.template(language, csvExportFormat(formatRaw, 'template'))));
  }

  /** Checks an inventory file, or loads it with `dryRun=false`: the lists are filled, the records wait for Apply. */
  @LongRunningRequest(BULK_WRITE_TIMEOUTS)
  @ImportRoute('software_inventory')
  @Post('file/import')
  @UseInterceptors(FileInterceptor('file', inventoryFileMulterOptions))
  async import(
    @UploadedFile() file: Express.Multer.File,
    @Query('dryRun') dryRun: string | undefined,
    @Query('complete') complete: string | undefined,
    @Query('language') languageRaw: string | undefined,
    @Tenant() ctx: TenantRequest,
    @Req() req?: Request,
  ) {
    const language = await languageOf(requireManager(ctx.manager), ctx.tenantId, ctx.userId || null, languageRaw);
    const result = await this.files.import({ file, dryRun: String(dryRun ?? 'true').toLowerCase() !== 'false', complete: String(complete ?? 'false').toLowerCase() === 'true', language }, optsOf(ctx));
    // Its import row first: after a large file, the statistics of the lists are read again, which commits the request.
    await recordImport(req, result);
    await analyzeAfterLargeImport(req, INVENTORY_TABLES, result);
    return result;
  }
}
