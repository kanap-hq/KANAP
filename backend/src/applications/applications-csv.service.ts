import { type CsvLanguage } from '../common/csv-sheet';
import { APPLICATION_FIXED_LABELS } from './application-fixed-labels';
import { ApplicationsListService } from './services/applications-list.service';
import { classificationReadState } from './services/application-classification';
import { ItOpsSettingsService, type ItOpsSettings } from '../it-ops-settings/it-ops-settings.service';
import { exportCatalogLabelsIn } from '../it-ops-settings/catalog-resolve';
import { lockApplicationNames } from './application-rules';
import { requireImportCatalogs } from '../it-ops-settings/catalog-resolve';
import { foldKey, noteNameMatch, proposalFor, undoneMatch } from '../common/name-matching';
import type { CsvImportContext, CsvImportRow, CsvSettledRow, ImportLookalikeChoice } from '../common/csv';
import { importCell, noteChange, noteCleared, refuseClear } from '../common/csv/csv-import-cells';
import { codedErrorOf } from './application-rules';
import { ApplicationsOwnersService, type ApplicationAudienceInput } from './services/applications-owners.service';
import { audienceNamesOf, companiesCell, departmentsCell, audienceRowInput, loadAudienceDirectory, loadStoredAudiences } from './application-audience-csv';
import { deploymentCellsOf, deploymentRowPlan, loadStoredDeployments, type DeploymentWrite } from './application-deployments-csv';
import { AppInstancesService } from '../app-instances/app-instances.service';
import { AppInstance } from '../app-instances/app-instance.entity';
import { InterfaceBinding } from '../interface-bindings/interface-binding.entity';
import { AppAssetAssignment } from '../app-asset-assignments/app-asset-assignment.entity';
import { lockApplicationsForRemoval, planDeploymentCompanyRemoval } from './application-company-removal';
import {
  ApplicationIndex,
  applicationState,
  decideLookalikes,
  lookalikeEntry,
  lookalikesResult,
  storedApplications,
  type LookalikeDecision,
} from './application-lookalikes';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import { Application } from './application.entity';
import { ApplicationOwner } from './application-owner.entity';
import { ApplicationDataResidency } from './application-data-residency.entity';
import { AuditService, type AuditSourceOptions } from '../audit/audit.service';
import { IntegratedDocumentsService } from '../knowledge/integrated-documents.service';
import { loadSlotBodies } from '../knowledge/integrated-document-bodies';
import { prepareRecoveredContent } from '../common/markdown-worker';
import {
  APPLICATION_DESCRIPTION_SLOT,
  keepApplicationSeed,
  sameApplicationDescription,
  withApplicationDescriptions,
  writeApplicationDescription,
} from './application-description';
import {
  CsvExportService,
  CsvImportService,
  CsvCallerAccess,
  CsvImportParams,
  CsvExportResult,
  CsvImportResult,
  CsvFieldInfo,
  CsvResolverService,
} from '../common/csv';
import type { ExportFileFormat } from '../common/xlsx';
import { applicationCsvConfig, applicationReadingConfig, changedApplicationColumns, csvOwnerKeys, csvResidencyCodes, sameKeys, usersByEmail } from './application-csv.config';
import { inIdOrder } from '../common/pagination';
import { shownVersions } from './application-software';
import { applicationVulnerabilityCounts } from '../vulnerabilities/vulnerability-reach-counts';
import {
  csvConfigForVulnerabilityFeed,
  VULNERABILITY_CSV_PROPERTY,
  vulnerabilityListFields,
} from '../vulnerabilities/vulnerability-list-column';

/**
 * Service for importing and exporting Applications via CSV (V2)
 *
 * Uses the standardized CSV infrastructure with:
 * - Numbered owner columns (business_owner_email_1, _2, ..., it_owner_email_1, ...: four at least)
 * - Proper FK resolution
 * - Two-phase import with validation
 */

type ExportLanguage = 'en' | 'fr' | 'de' | 'es';

/** The screen's names of the fixed values (not tenant catalogs), per export language (`APPLICATION_FIXED_LABELS`). */
export function exportFixedLabelsIn(row: Record<string, any>, language: ExportLanguage): void {
  for (const [field, labels] of Object.entries(APPLICATION_FIXED_LABELS)) {
    const label = labels[String(row[field])]?.[language];
    if (label) row[field] = label;
  }
}

/** The columns of an application that hold the code of a catalog. */
const catalogsOf = (settings: ItOpsSettings) => ({
  category: { list: 'applicationCategories', options: settings.applicationCategories },
  lifecycle: { list: 'lifecycleStates', options: settings.lifecycleStates },
  criticality: { list: 'businessCriticalityLevels', options: settings.businessCriticalityLevels },
  cyber_criticality: { list: 'cyberCriticalityLevels', options: settings.cyberCriticalityLevels },
  recovery_wave: { list: 'recoveryWaves', options: settings.recoveryWaves },
  data_class: { list: 'dataClasses', options: settings.dataClasses },
  access_methods: { list: 'accessMethods', options: settings.accessMethods },
});

/**
 * What one import learns of the rows that look like an application (lot I3 of 26.11.9): the decisions,
 * the choices followed, and the columns each update changes.
 */
type LookalikeState = {
  decisions: Map<number, LookalikeDecision>;
  followed: ImportLookalikeChoice[];
  fields: Map<number, string[]>;
  /** The applications the load locked as "Update APP-n" targets (`lookalikeTargets`); none on a check. */
  locked?: Set<string>;
};

/** A row the load wrote: the application it saved, and its cells (by column), for its owners and data residency. */
type WrittenRow = { id: string; raw: Record<string, string> };

/** The audience each row asks, by its cells (`raw`), when it changes the stored one (`application-audience-csv.ts`). */
type AudienceWrites = Map<Record<string, string>, ApplicationAudienceInput>;

/** The deployments each row creates or changes, by its cells (`raw`), when it changes any (`application-deployments-csv.ts`). */
type DeploymentWrites = Map<Record<string, string>, DeploymentWrite[]>;

/** The text of a cell, by the clearing rule: empty for a blank cell and for `-`. */
function cellValue(raw: Record<string, string>, column: string): string {
  const cell = importCell(raw, column);
  return cell.kind === 'value' ? cell.text : '';
}

const dayOf = (value: unknown): string => (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);

@Injectable()
export class ApplicationsCsvService {
  /** The writer of the companies and departments, every write of them goes through it (made here: the same repository and audit). */
  private readonly audienceWriter: ApplicationsOwnersService;
  /** The writer of the deployments, the Deployments tab's service, made on first use (the same repositories, audit and settings). */
  private deploymentService: AppInstancesService | null = null;

  constructor(
    @InjectRepository(Application) private readonly apps: Repository<Application>,
    @InjectRepository(ApplicationOwner) private readonly owners: Repository<ApplicationOwner>,
    @InjectRepository(ApplicationDataResidency) private readonly residency: Repository<ApplicationDataResidency>,
    private readonly exportSvc: CsvExportService,
    private readonly importSvc: CsvImportService,
    private readonly resolver: CsvResolverService,
    private readonly audit: AuditService,
    private readonly listService: ApplicationsListService,
    private readonly itOpsSettings: ItOpsSettingsService,
    @Optional() private readonly integratedDocuments?: IntegratedDocumentsService,
  ) {
    this.audienceWriter = new ApplicationsOwnersService(apps, audit);
  }

  /** A cell that gives back what the export showed (the version of the tracked software, its end of support) types nothing on the application. */
  private async keepTypedVersions(rows: CsvImportRow[], { manager, tenantId }: CsvImportContext): Promise<void> {
    const updates = rows.filter((row) => row.existingEntity);
    const shown = await shownVersions(manager, tenantId, updates.map((row) => row.existingEntity.id));
    for (const { parsed, existingEntity: stored } of updates) {
      const seen = shown.get(stored.id);
      if (seen?.version && parsed.version === seen.version) parsed.version = stored.version;
      if (seen?.end_of_support_date && parsed.end_of_support_date && dayOf(parsed.end_of_support_date) === seen.end_of_support_date) parsed.end_of_support_date = stored.end_of_support_date;
    }
  }

  private get deploymentWriter(): AppInstancesService {
    const manager = this.apps.manager;
    this.deploymentService ??= new AppInstancesService(
      manager.getRepository(AppInstance), this.apps, manager.getRepository(InterfaceBinding), manager.getRepository(AppAssetAssignment),
      this.audit, this.itOpsSettings,
    );
    return this.deploymentService;
  }

  /**
   * Export applications to CSV format (V2).
   */
  async export<F extends ExportFileFormat = 'csv'>(opts: {
    manager: EntityManager;
    tenantId: string;
    /** The screen language: separator, days, decimal mark and yes or no (`csv-sheet`). */
    language: CsvLanguage;
    scope?: 'template' | 'data';
    fields?: string[];
    preset?: string;
    lifecycle?: string;
    criticality?: string;
    status?: string;
    query?: Record<string, unknown>;
    /** `csv` (default) or `xlsx` (data only: a template is CSV). */
    format?: F;
  }): Promise<CsvExportResult<F>> {
    const { manager, tenantId, scope, fields, preset, lifecycle, criticality, status } = opts;

    // The template is the data export's headers, in the language of the file, for the importable
    // columns: the common export titles them from the same config (`headerLabels`) and in the same
    // order as the data export, and refuses `format=xlsx` (a template is a CSV). No row is read.
    if (scope === 'template') {
      return this.exportSvc.export(csvConfigForVulnerabilityFeed(applicationCsvConfig), [], {
        manager,
        tenantId,
        scope: 'template',
        language: opts.language,
        format: opts.format,
      });
    }

    // Build query for applications with related data
    let queryBuilder = manager
      .getRepository(Application)
      .createQueryBuilder('app')
      .where('app.tenant_id = :tenantId', { tenantId });

    // Apply filters
    if (lifecycle) {
      queryBuilder = queryBuilder.andWhere('app.lifecycle = :lifecycle', { lifecycle });
    }
    if (criticality) {
      queryBuilder = queryBuilder.andWhere('app.criticality = :criticality', { criticality });
    }
    if (status) {
      queryBuilder = queryBuilder.andWhere('app.status = :status', { status });
    }

    const filters = typeof opts.query?.filters === 'string' ? JSON.parse(opts.query.filters) : { ...(opts.query?.filters as any || {}) };
    for (const [field, value] of Object.entries({ lifecycle, criticality, status })) if (value) filters[field] = { filterType: 'set', values: [value] };
    const matching = await this.listService.listIds({ ...opts.query, filters: JSON.stringify(filters), __classificationExport: true }, { manager, tenantId });
    if (!matching.ids.length) queryBuilder.andWhere('FALSE');
    else queryBuilder.andWhere('app.id = ANY(:ids)', { ids: matching.ids });
    const applications = inIdOrder(await queryBuilder.getMany(), matching.ids);
    const appIds = applications.map((app) => app.id);
    const reading = preset === 'reading';
    const audiences = await audienceNamesOf(manager, tenantId, appIds);
    const deployments = await deploymentCellsOf(manager, tenantId, appIds, reading ? opts.language : undefined);
    const shown = await shownVersions(manager, tenantId, appIds);
    for (const app of applications) {
      Object.assign(app, { _audience: audiences.get(app.id), _deployments: deployments.get(app.id) ?? '' }, shown.get(app.id));
    }
    const options = { manager, tenantId, scope, fields, preset, language: opts.language, format: opts.format };
    // The reading copy needs no descriptions, owner emails, catalogs or vulnerability data.
    if (reading) return this.exportSvc.export(applicationReadingConfig, applications, options);

    await withApplicationDescriptions(manager, tenantId, applications);
    // Users never see codes: catalog-backed columns are exported as names (import accepts either).
    const settings = await this.itOpsSettings.getSettings(tenantId, { manager });
    for (const app of applications) {
      Object.assign(app, classificationReadState(app));
      exportFixedLabelsIn(app, opts.language);
      exportCatalogLabelsIn(app, catalogsOf(settings), opts.language);
    }

    // Load related data for export
    if (applications.length > 0) {
      // Load owners with user data
      const ownersWithUsers = await manager.query(`
        SELECT o.application_id, o.user_id, o.owner_type, u.email
        FROM application_owners o
        JOIN users u ON u.id = o.user_id
        WHERE o.tenant_id = $2 AND o.application_id = ANY($1)
        ORDER BY o.created_at ASC
      `, [appIds, tenantId]);

      const ownersByApp = new Map<string, any[]>();
      for (const owner of ownersWithUsers) {
        if (!ownersByApp.has(owner.application_id)) {
          ownersByApp.set(owner.application_id, []);
        }
        ownersByApp.get(owner.application_id)!.push({
          owner_type: owner.owner_type,
          user: { email: owner.email },
        });
      }

      // Load data residency
      const residencyRows = await manager.query(`
        SELECT application_id, country_iso
        FROM application_data_residency
        WHERE tenant_id = $2 AND application_id = ANY($1)
        ORDER BY created_at ASC
      `, [appIds, tenantId]);

      const residencyByApp = new Map<string, any[]>();
      for (const row of residencyRows) {
        if (!residencyByApp.has(row.application_id)) {
          residencyByApp.set(row.application_id, []);
        }
        residencyByApp.get(row.application_id)!.push({ country_iso: row.country_iso });
      }

      // Vulnerabilities to review and severe ones (shared module) of the applications the list
      // reads in the user's scope, empty for an application out of service.
      const vulnerabilityCounts = await applicationVulnerabilityCounts(manager, tenantId, appIds);
      // Attach to applications
      for (const app of applications) {
        (app as any)._owners = ownersByApp.get(app.id) || [];
        (app as any)._dataResidency = residencyByApp.get(app.id) || [];
        (app as any)[VULNERABILITY_CSV_PROPERTY] = vulnerabilityListFields(vulnerabilityCounts.get(app.id));
      }
    }

    // Build CSV content - owner columns are now handled via COMPUTED fields in config
    return this.exportSvc.export(csvConfigForVulnerabilityFeed(applicationCsvConfig), applications, options);
  }

  /**
   * Import applications from CSV file (V2).
   */
  async import(
    file: Express.Multer.File,
    params: CsvImportParams,
    opts: {
      manager: EntityManager;
      tenantId: string;
      userId?: string | null;
      /** The source of each record's history row (Kad's card); without it, the person's. */
      audit?: AuditSourceOptions;
      /** The screen language: a missing column is named by its title in this language. */
      language?: CsvLanguage;
      /** The person's rights: a name is found beyond case in the families they read. */
      access?: CsvCallerAccess;
    },
  ): Promise<CsvImportResult> {
    return opts.manager.transaction(async (manager) => {
      // The catalogs against a settings save (`lockClassificationCatalog`): FOR NO KEY UPDATE, so the
      // foreign key checks of the tenant's other tables do not wait for the import.
      await manager.query('SELECT id FROM tenants WHERE id = $1 FOR NO KEY UPDATE', [opts.tenantId]);
      await lockApplicationNames(manager, opts.tenantId);
      const result = await this.importLocked(file, params, { ...opts, manager });
      if (!params.dryRun && !result.ok && result.errors.some((error) => error.row === 0)) throw new BadRequestException(result);
      return result;
    });
  }

  private async importLocked(file: Express.Multer.File, params: CsvImportParams, opts: { manager: EntityManager; tenantId: string; userId?: string | null; language?: CsvLanguage; access?: CsvCallerAccess }): Promise<CsvImportResult> {
    // The tenant row is locked FOR NO KEY UPDATE by import(): the catalogs read here cannot change underneath.
    const itOpsSettings = await this.itOpsSettings.getSettings(opts.tenantId, { manager: opts.manager });
    // The rows the load wrote, with the application each saved: a row the operation skipped (an
    // existing application in "add new only", a new one in "update only"), found unchanged or left out
    // (it looks like an application) keeps the owners and residency of every application.
    const written: WrittenRow[] = [];
    const look: LookalikeState = { decisions: new Map(), followed: [], fields: new Map() };
    // The description of each application a row updates, as its page shows it (`settleDescriptions`).
    const descriptions = new Map<string, string | null>();
    const audiences: AudienceWrites = new Map();
    const deployments: DeploymentWrites = new Map();
    const changesDescription = async (entity: any) => !(await sameApplicationDescription(descriptions.get(String(entity.id)), entity.description));
    const config = {
      ...applicationCsvConfig,
      lockAlso: (rows: Array<{ raw: Record<string, string>; rowNumber: number; found: any | null }>, context: CsvImportContext) =>
        this.lookalikeTargets(rows, context, look),
      settleRows: async (rows: Array<{ raw: Record<string, string>; rowNumber: number; found: any | null }>, context: CsvImportContext) =>
        this.settleDescriptions(await this.settleRows(rows, context, look), context, descriptions),
      afterValidate: async (rows: CsvImportRow[], context: CsvImportContext) => {
        await applicationCsvConfig.afterValidate!(rows, context);
        for (const row of rows) {
          // "Update APP-n": the application keeps its name, the file's name having found it (T-I3j).
          if (look.decisions.get(row.rowNumber)?.action === 'update' && row.existingEntity) row.parsed.name = row.existingEntity.name;
        }
        this.supplierFromEditor(rows, context);
        await this.keepTypedVersions(rows, context);
        await this.checkAudiences(rows, context, audiences);
        for (const row of rows) {
          // A new application is used by the whole group unless its row names companies.
          if (!row.existingEntity) row.parsed.all_companies = audiences.get(row.raw)?.all_companies !== false;
        }
        await this.checkDeployments(rows, context, audiences, deployments);
      },
      labelsIn: async (copy: any, context: CsvImportContext) => {
        exportFixedLabelsIn(copy, context.language ?? 'en');
        exportCatalogLabelsIn(copy, catalogsOf(await requireImportCatalogs(context)), context.language ?? 'en');
      },
      sameAsStored: async (rows: CsvImportRow[], context: CsvImportContext) => {
        // A row whose companies, departments or deployments change is written, its other columns aside.
        const same = (await applicationCsvConfig.sameAsStored!(rows, context))
          .map((value, i) => value && !audiences.has(rows[i].raw) && !deployments.has(rows[i].raw));
        await this.tellAudienceChanges(rows, context, audiences, deployments);
        const updates = rows.map((row, i) => [row, i] as const).filter(([row]) => look.decisions.get(row.rowNumber)?.action === 'update');
        if (updates.length > 0) {
          const settings = await requireImportCatalogs(context);
          for (const [row, i] of updates) look.fields.set(row.rowNumber, same[i] === true ? [] : changedApplicationColumns(row, settings));
        }
        return same;
      },
      beforeCommit: async (entities: any[], context: CsvImportContext) => {
        await applicationCsvConfig.beforeCommit!(entities, context);
        // An updated application with no document yet, whose description changes: the document of the
        // text it replaces, while the column still holds it (the save writes it next).
        if (!this.integratedDocuments) return;
        for (const entity of entities) {
          if (!entity.id || !descriptions.has(String(entity.id)) || !(await changesDescription(entity))) continue;
          await keepApplicationSeed(this.integratedDocuments, String(entity.id), { manager: context.manager, userId: context.userId, audit: context.audit });
        }
      },
      afterCommit: async (_entities: any[], context: CsvImportContext, rows: Array<{ row: CsvImportRow; entity: any }> = []) => {
        for (const { row, entity } of rows) if (entity?.id) written.push({ id: String(entity.id), raw: row.raw });
        await this.writeDescriptions(rows, context, changesDescription);
      },
    };
    // The names before the load, to find the renamed applications afterwards.
    const namesBefore = params.dryRun ? new Map<string, string>() : new Map<string, string>(
      (await opts.manager.query(`SELECT id::text AS id, name FROM applications WHERE tenant_id = $1`, [opts.tenantId]))
        .map((row: { id: string; name: string }) => [row.id, row.name] as const),
    );
    const result = await this.importSvc.import(config, file, params, { ...opts, itOpsSettings });
    // Given whenever the rows were judged, none listed included: the load sends the choices back (C6).
    if (look.followed.length > 0) {
      const entries = [...look.decisions.values()].sort((a, b) => a.line - b.line).map((decision) => lookalikeEntry(decision, look.fields.get(decision.line)));
      result.lookalikes = lookalikesResult(entries, look.followed);
    }

    // If successful and not dry run, handle owners and data residency
    if (result.ok && !params.dryRun) {
      await this.handleOwnerImport(written, opts);
      await this.handleDataResidencyImport(written, opts);
      await this.handleAudienceImport(written, audiences, opts);
      await this.handleDeploymentImport(written, deployments, opts);
      await this.syncRenamedDocumentTitles(namesBefore, new Set(written.map((row) => row.id)), opts);
    }

    return result;
  }

  /**
   * The rows that would create an application and look like one the person reads (lot I3 of 26.11.9,
   * T-I3d): left out unless the person chose otherwise (`params.lookalikes`), created anyway, or the
   * update of that application. A row the uniqueness rule finds (by its id or name) stays an update. In
   * "update only" nothing changes; in "add new only" no row may update one. A row whose situation changed
   * since the check it was chosen on is refused, and the import writes nothing (T-I3j, review 3): the
   * application it updates changed (`CSV_LOOKALIKE_CHANGED`, its row, owners or data residency, read once
   * locked) or is gone (`CSV_LOOKALIKE_GONE`), or its name now finds an application and it would write
   * (`CSV_LOOKALIKE_NAME_FOUND`). A load refuses a row the check would have created that looks like an
   * application since (`CSV_LOOKALIKE_NEW`); a check lists it, left out (review 4, C6).
   */
  /** The lookalike decision of each row (none in "update only": no row looks like another there). */
  private async decideLookalikes(
    rows: Array<{ raw: Record<string, string>; rowNumber: number; found: any | null }>,
    context: CsvImportContext,
  ): Promise<ReturnType<typeof decideLookalikes> | null> {
    const { params } = context;
    if (params.operation === 'update_only') return null;
    const index = new ApplicationIndex(await storedApplications(context.manager, context.tenantId));
    return decideLookalikes(rows.map((row) => {
      const name = cellValue(row.raw, 'name');
      const keys = !name ? null : row.found
        ? { name, supplierId: null, editor: null }
        : { name, supplierId: this.rowSupplier(row.raw, context), editor: cellValue(row.raw, 'editor') || null };
      return { line: row.rowNumber, foundId: row.found ? String(row.found.id) : null, keys };
    }), index, params.lookalikes ?? [], { updatable: params.operation !== 'insert_only' });
  }

  /**
   * The applications the rows update as "Update APP-n" (lot I7b of 26.12.1): the load locks them with
   * those its file finds, in one statement in id order (`lockAlso`), before any write, as the change in
   * bulk locks its applications. Locked after those, they could meet it in the other order (40P01).
   */
  private async lookalikeTargets(
    rows: Array<{ raw: Record<string, string>; rowNumber: number; found: any | null }>,
    context: CsvImportContext,
    look: LookalikeState,
  ): Promise<string[]> {
    const decided = await this.decideLookalikes(rows, context);
    const targets = decided ? updateTargets(decided) : [];
    look.locked = new Set(targets);
    if (rows.some(({ raw }) => raw.companies?.trim() || raw.deployments?.trim())) {
      // Take both ends and the middleware together, before the import locks the selected
      // applications. A subsequent audience or deployment write cannot invert that order.
      const selected = rows.flatMap(({ found }) => found?.id ? [String(found.id)] : []);
      await lockApplicationsForRemoval(context.manager, context.tenantId, [...targets, ...selected]);
    }
    return targets;
  }

  private async settleRows(
    rows: Array<{ raw: Record<string, string>; rowNumber: number; found: any | null }>,
    context: CsvImportContext,
    look: LookalikeState,
  ): Promise<CsvSettledRow[]> {
    const { params } = context;
    const decided = await this.decideLookalikes(rows, context);
    if (!decided) return rows.map((row) => ({ entity: row.found }));
    look.decisions = decided.decisions;
    look.followed = decided.followed;
    // The applications updated, locked in id order, then their state read again: nothing changes them
    // before the commit (every other writer of their owners locks them FOR UPDATE first).
    // The load already holds them FOR NO KEY UPDATE, with those the file finds (`lookalikeTargets`): no
    // other order, and no stronger lock, which a page holding one FOR KEY SHARE would wait for.
    // A target the load did not lock (the application it looked like went, another one looks like
    // its row since): never locked here, out of the id order; its row is refused below.
    const ids = updateTargets(decided).filter((id) => !look.locked || look.locked.has(id));
    const stored: any[] = ids.length === 0 ? [] : await context.manager.query(
      `SELECT * FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR NO KEY UPDATE`,
      [context.tenantId, ids],
    );
    const states = new Map((ids.length === 0 ? [] : await storedApplications(context.manager, context.tenantId, ids)).map((app) => [app.id, applicationState(app)]));
    return rows.map((row): CsvSettledRow => {
      // A refusal of the whole row: no column to name.
      const refuse = (code: string, message: string, ref?: string): CsvSettledRow => ({
        entity: row.found,
        errors: [{ row: row.rowNumber, message, code, ...(ref !== undefined ? { params: { ref } } : {}) }],
      });
      const holder = decided.nameFound.get(row.rowNumber);
      if (holder) {
        const ref = holder.sequential_id || holder.name;
        return refuse('CSV_LOOKALIKE_NAME_FOUND', `${ref} took this name after the check.`, ref);
      }
      const decision = decided.decisions.get(row.rowNumber);
      if (!decision) return { entity: row.found };
      const ref = decision.app?.sequential_id || decision.app?.name || '';
      if (decision.appeared && !params.dryRun) return refuse('CSV_LOOKALIKE_NEW', `The row looks like ${ref} since the check.`, ref);
      if (decision.gone) return refuse('CSV_LOOKALIKE_GONE', 'The application chosen at the check no longer exists.');
      if (decision.action === 'ignore') {
        return {
          leaveOut: true,
          warnings: decision.claimedBy === undefined ? [] : [{
            row: row.rowNumber,
            message: `Looks like ${ref}, already updated by line ${decision.claimedBy}. Left out.`,
            code: 'CSV_LOOKALIKE_SAME_RECORD',
            params: { ref, other: decision.claimedBy },
          }],
        };
      }
      if (decision.action === 'create') return { entity: null };
      if (look.locked && !look.locked.has(String(decision.id))) return refuse('CSV_LOOKALIKE_NEW', `The row looks like ${ref} since the check.`, ref);
      const entity = stored.find((app) => String(app.id) === decision.id) ?? null;
      if (!entity) return refuse('CSV_LOOKALIKE_GONE', 'The application chosen at the check no longer exists.');
      decision.state = states.get(decision.id) ?? decision.state;
      if (decision.expected !== undefined && decision.expected !== decision.state) {
        return { entity, errors: [{ row: row.rowNumber, message: `${ref} changed since the check.`, code: 'CSV_LOOKALIKE_CHANGED', params: { ref } }] };
      }
      return { entity };
    });
  }

  /**
   * The description of the application a row updates is its document's text, never the column, its
   * seed (decision P14 of 26.12.1): the clearing rule and the unchanged check read the document. An
   * application with no document yet holds it in that seed, read as the Markdown its page makes of it
   * when it opens (`prepareRecoveredContent`), as for a project's purpose (`settleWithSlotBodies`).
   */
  private async settleDescriptions(settled: CsvSettledRow[], context: CsvImportContext, descriptions: Map<string, string | null>): Promise<CsvSettledRow[]> {
    const entityOf = (row: CsvSettledRow) => ('entity' in row ? row.entity : null);
    const ids = settled.flatMap((row) => (entityOf(row) ? [String(entityOf(row).id)] : []));
    const bodies = await loadSlotBodies(context.manager, context.tenantId, 'applications', ids, [APPLICATION_DESCRIPTION_SLOT]);
    // One row after the other: a seed is read in the Markdown workers, which keep two calls of a person
    // waiting at most (`markdown-worker.ts`); rows read at once were refused past three.
    const out: CsvSettledRow[] = [];
    for (const row of settled) {
      const entity = entityOf(row);
      if (!entity || !('entity' in row)) {
        out.push(row);
        continue;
      }
      const id = String(entity.id);
      const description = bodies.get(id)?.get(APPLICATION_DESCRIPTION_SLOT) ?? await prepareRecoveredContent(entity.description);
      descriptions.set(id, description);
      out.push({ ...row, entity: { ...entity, description } });
    }
    return out;
  }

  /**
   * The descriptions the load wrote, into each application's document (created with it when the
   * application has none): a new application's when it has one, an updated one's when it changed.
   */
  private async writeDescriptions(
    rows: Array<{ row: CsvImportRow; entity: any }>,
    context: CsvImportContext,
    changesDescription: (entity: any) => Promise<boolean>,
  ): Promise<void> {
    if (!this.integratedDocuments) return;
    const writes: Array<{ id: string; description: string | null }> = [];
    for (const { row, entity } of rows) {
      if (!entity?.id) continue;
      const write = row.isInsert ? !!String(entity.description ?? '').trim() : await changesDescription(entity);
      if (write) writes.push({ id: String(entity.id), description: entity.description ?? null });
    }
    if (writes.length === 0) return;
    // The name and reference the documents' titles carry (a new application's is given on insert).
    const apps: Array<{ id: string; tenant_id: string; name: string; sequential_id: string | null }> = await context.manager.query(
      `SELECT id::text AS id, tenant_id::text AS tenant_id, name, sequential_id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [context.tenantId, writes.map((write) => write.id)],
    );
    const byId = new Map(apps.map((app) => [app.id, app]));
    for (const { id, description } of writes) {
      const app = byId.get(id);
      if (!app) continue;
      await writeApplicationDescription(this.integratedDocuments, app, description, { manager: context.manager, userId: context.userId, audit: context.audit });
    }
  }

  /**
   * The supplier a row names, as the import resolves it (Kad's proposal, the name case aside, then
   * accents aside for a person who reads the suppliers and did not undo it), else, for a blank supplier
   * cell, the one its publisher names (`editorSupplier`); null for none, and for `-`.
   */
  private rowSupplier(raw: Record<string, string>, context: CsvImportContext): string | null {
    const supplier = importCell(raw, 'supplier_name');
    if (supplier.kind === 'clear') return null;
    if (supplier.kind === 'blank') {
      const editor = cellValue(raw, 'editor');
      return editor ? this.editorSupplier(editor, context)?.id ?? null : null;
    }
    const cell = supplier.text;
    const undone = undoneMatch(context.params.unmatched, 'supplier_name', cell);
    const reads = this.resolver.matchesBeyondCase('suppliers', context.access);
    const proposal = undone || !reads ? undefined : proposalFor(context.params.proposals, 'supplier_name', cell);
    if (proposal !== undefined) {
      const target = this.resolver.resolveName('suppliers', proposal, context.resolverCache, { beyondCase: false });
      if (target.kind === 'one') return target.entry.id;
    }
    const found = this.resolver.resolveName('suppliers', cell, context.resolverCache, { beyondCase: !undone && reads });
    return found.kind === 'one' ? found.entry.id : null;
  }

  /**
   * The supplier an application's publisher names (lot I3 of 26.11.9, T-I3k): one supplier of that
   * name, exactly, case or accents aside, for a person who reads the suppliers and did not undo the
   * match (`unmatched`, column `supplier_name`, the publisher's value). Several, or none: none.
   */
  private editorSupplier(editor: string, context: CsvImportContext): { id: string; target: string; ref: string | null } | null {
    if (!this.resolver.matchesBeyondCase('suppliers', context.access)) return null;
    if (undoneMatch(context.params.unmatched, 'supplier_name', editor)) return null;
    const found = this.resolver.resolveName('suppliers', editor, context.resolverCache, { beyondCase: true });
    return found.kind === 'one' ? { id: found.entry.id, target: found.target, ref: found.ref } : null;
  }

  /**
   * A row that gives a publisher and a blank supplier cell (or no supplier column) is linked to the
   * supplier its publisher names (T-I3k), a match listed (`origin: 'editor'`) that the person may undo.
   * A supplier stored on the application the row updates is kept; `-` on the supplier removes it, and
   * the publisher links none.
   */
  private supplierFromEditor(rows: CsvImportRow[], context: CsvImportContext): void {
    for (const row of rows) {
      if (row.errors.length > 0 || importCell(row.raw, 'supplier_name').kind !== 'blank') continue;
      const editor = cellValue(row.raw, 'editor');
      const existing = row.existingEntity;
      if (!editor) continue;
      if (existing?.supplier_id) continue;
      const supplier = this.editorSupplier(editor, context);
      if (!supplier) continue;
      row.parsed.supplier_id = supplier.id;
      if (context.nameMatches) {
        noteNameMatch(context.nameMatches, {
          column: 'supplier_name', name: null, value: editor, target: supplier.target, ref: supplier.ref, origin: 'editor', reason: 'editor', undoable: true,
        }, row.rowNumber);
      }
    }
  }

  /**
   * A renamed application: its description document's title follows (`APP-4 - New name - Overview`),
   * as on a rename from the workspace.
   */
  private async syncRenamedDocumentTitles(namesBefore: Map<string, string>, written: Set<string>, opts: { manager: EntityManager; tenantId: string; userId?: string | null; audit?: AuditSourceOptions }) {
    if (!this.integratedDocuments) return;
    const renamed = [...written].filter((id) => namesBefore.has(id));
    if (renamed.length === 0) return;
    const rows: Array<{ id: string; tenant_id: string; name: string; sequential_id: string | null }> = await opts.manager.query(
      `SELECT id::text AS id, tenant_id::text AS tenant_id, name, sequential_id FROM applications WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
      [opts.tenantId, renamed],
    );
    for (const row of rows) {
      if (namesBefore.get(row.id) === row.name) continue;
      await this.integratedDocuments.syncTitles('applications', {
        id: row.id,
        tenant_id: row.tenant_id,
        item_number: null,
        name: row.name,
        reference_label: String(row.sequential_id || '').trim() || row.id,
      }, opts.userId ?? null, { manager: opts.manager, audit: opts.audit });
    }
  }

  /**
   * The companies and departments each row gives (`application-audience-csv.ts`), at the check as at
   * the load: a value the file cannot name, then the writer's own checks on what it names
   * (`checkCompaniesAndDepartments`: a company or a department unknown, disabled and newly chosen, or
   * outside the companies), each refused for its row with the writer's code, the other rows read on.
   * The rows that change the stored audience are kept in `audiences`, written after the load.
   */
  private async checkAudiences(rows: CsvImportRow[], context: CsvImportContext, audiences: AudienceWrites): Promise<void> {
    audiences.clear();
    const asking = rows.filter((row) => importCell(row.raw, 'companies').kind !== 'blank' || importCell(row.raw, 'departments').kind !== 'blank');
    if (asking.length === 0) return;
    const directory = await loadAudienceDirectory(context.manager, context.tenantId);
    const existing = asking.filter((row) => row.existingEntity?.id).map((row) => row.existingEntity);
    const stored = await loadStoredAudiences(context.manager, context.tenantId, existing);
    for (const row of asking) {
      const appId = row.existingEntity?.id ? String(row.existingEntity.id) : null;
      const input = audienceRowInput(row.raw, directory, appId ? stored.get(appId) ?? null : null);
      if (!input) continue;
      if ('errors' in input) {
        for (const error of input.errors) row.errors.push({ row: row.rowNumber, column: error.column, message: error.message, code: error.code, params: error.params });
        continue;
      }
      if (!input.changed) continue;
      try {
        await this.audienceWriter.checkCompaniesAndDepartments(appId, input.body, { manager: context.manager, tenantId: context.tenantId });
      } catch (error: any) {
        const refusal = codedErrorOf(error);
        if (!refusal.code) throw error;
        const column = refusal.code.includes('DEPARTMENT') ? 'departments' : 'companies';
        row.errors.push({ row: row.rowNumber, column, message: error.message, code: refusal.code, ...(refusal.params ? { params: refusal.params as Record<string, string> } : {}) });
        continue;
      }
      if (appId) noteCleared(row, input.removed);
      audiences.set(row.raw, input.body);
    }
  }

  /** The companies, departments and deployments the rows change, before and after, for the changes the result lists. */
  private async tellAudienceChanges(rows: CsvImportRow[], context: CsvImportContext, audiences: AudienceWrites, deployments: DeploymentWrites): Promise<void> {
    const changing = rows.filter((row) => row.existingEntity?.id && (audiences.has(row.raw) || deployments.has(row.raw)));
    if (changing.length === 0) return;
    const ids = changing.map((row) => String(row.existingEntity.id));
    const stored = await audienceNamesOf(context.manager, context.tenantId, ids);
    const cells = await deploymentCellsOf(context.manager, context.tenantId, ids, undefined);
    for (const row of changing) {
      const id = String(row.existingEntity.id);
      if (audiences.has(row.raw)) {
        for (const [column, before] of [['companies', companiesCell(stored.get(id))], ['departments', departmentsCell(stored.get(id))]] as const) {
          const cell = importCell(row.raw, column);
          if (cell.kind !== 'blank' && foldKey(before) !== foldKey(cell.kind === 'value' ? cell.text : '')) noteChange(row, column, before);
        }
      }
      if (deployments.has(row.raw)) noteChange(row, 'deployments', cells.get(id) ?? null);
    }
  }

  /**
   * The companies and departments of the rows the load wrote, through the writer of the audience, on
   * the application each row wrote. The load holds each one FOR NO KEY UPDATE (`handleOwnerImport`):
   * the writer takes no stronger lock here (`lockedByCaller`).
   */
  private async handleAudienceImport(
    written: readonly WrittenRow[],
    audiences: AudienceWrites,
    opts: { manager: EntityManager; tenantId: string; userId?: string | null; audit?: AuditSourceOptions },
  ) {
    for (const { id, raw } of written) {
      const body = audiences.get(raw);
      if (!body) continue;
      await this.audienceWriter.replaceCompaniesAndDepartments(id, body, opts.userId ?? null, {
        manager: opts.manager,
        lockedByCaller: true,
        ...(opts.audit?.source ? { audit: { source: opts.audit.source, sourceRef: opts.audit.sourceRef ?? null } } : {}),
      });
    }
  }

  /**
   * The deployments each row gives (`application-deployments-csv.ts`), at the check as at the load,
   * once its companies are known (those its Companies cell gives, else the stored ones): a value the
   * file cannot read, a company outside the application, an ambiguous entry, and a change of an
   * existing deployment that stops serving a company something depends on, a shared deployment given
   * companies included (the guided removal's thread:
   * `DEPLOYMENT_COMPANY_REMOVAL_HAS_EFFECTS`, the import never runs it) are refused for the row.
   * `-` is refused: the import deletes no deployment. The rows that create or change one are kept in
   * `deployments`, written after the load.
   */
  private async checkDeployments(rows: CsvImportRow[], context: CsvImportContext, audiences: AudienceWrites, deployments: DeploymentWrites): Promise<void> {
    deployments.clear();
    const asking = rows.filter((row) => row.errors.length === 0 && importCell(row.raw, 'deployments').kind !== 'blank');
    if (asking.length === 0) return;
    const directory = await loadAudienceDirectory(context.manager, context.tenantId);
    const existing = asking.filter((row) => row.existingEntity?.id).map((row) => row.existingEntity);
    const storedAudiences = await loadStoredAudiences(context.manager, context.tenantId, existing);
    const storedDeployments = await loadStoredDeployments(context.manager, context.tenantId, existing.map((app) => String(app.id)));
    for (const row of asking) {
      if (importCell(row.raw, 'deployments').kind === 'clear') {
        refuseClear(row, 'deployments');
        continue;
      }
      const appId = row.existingEntity?.id ? String(row.existingEntity.id) : null;
      const body = audiences.get(row.raw);
      const companyIds = body
        ? (body.all_companies === true ? directory.companies.map((company) => company.id) : (body.company_ids as string[] | undefined) ?? [])
        // A new application whose row names no company is used by the whole group.
        : (appId ? storedAudiences.get(appId)?.companyIds ?? [] : directory.companies.map((company) => company.id));
      const plan = deploymentRowPlan(row.raw, directory, appId ? storedDeployments.get(appId) ?? [] : [], companyIds);
      if (!plan) continue;
      if ('errors' in plan) {
        for (const error of plan.errors) row.errors.push({ row: row.rowNumber, column: error.column, message: error.message, code: error.code, params: error.params });
        continue;
      }
      for (const write of plan.writes) {
        // Measured on the companies it serves: a shared deployment given companies may narrow them.
        if (write.kind !== 'update') continue;
        const removal = await planDeploymentCompanyRemoval(context.manager, context.tenantId, write.id, { companyIds: write.companyIds, shared: false }, context.userId ?? null);
        if (removal.items.length === 0) continue;
        const name = removal.companies[0]?.name ?? '';
        row.errors.push({
          row: row.rowNumber,
          column: 'deployments',
          code: 'DEPLOYMENT_COMPANY_REMOVAL_HAS_EFFECTS',
          message: `Removing the company "${name}" from a deployment changes interface instances. Change it from the application's page, which shows what goes with it.`,
          params: { name },
        });
      }
      if (row.errors.length > 0 || plan.writes.length === 0) continue;
      deployments.set(row.raw, plan.writes);
    }
  }

  /**
   * The deployments of the rows the load wrote, through the Deployments tab's service, on the
   * application each row wrote, after its companies: created with their name and companies (none:
   * shared), or given the companies the row names (never none: the import makes no deployment shared).
   * Its checks and audit rows are the screen's.
   */
  private async handleDeploymentImport(
    written: readonly WrittenRow[],
    deployments: DeploymentWrites,
    opts: { manager: EntityManager; tenantId: string; userId?: string | null; audit?: AuditSourceOptions },
  ) {
    const serviceOpts = { manager: opts.manager, tenantId: opts.tenantId, ...(opts.audit?.source ? { audit: { source: opts.audit.source, sourceRef: opts.audit.sourceRef ?? null } } : {}) };
    for (const { id, raw } of written) {
      for (const write of deployments.get(raw) ?? []) {
        if (write.kind === 'create') {
          await this.deploymentWriter.create(id, { environment: write.environment, name: write.name, company_ids: write.companyIds }, opts.userId ?? null, serviceOpts);
        } else {
          await this.deploymentWriter.update(write.id, { company_ids: write.companyIds }, opts.userId ?? null, serviceOpts);
        }
      }
    }
  }

  /**
   * The owners the rows the load wrote name, on the application each row wrote (by its id: a row left
   * out, or that updates APP-n under another name, never reaches another one).
   */
  private async handleOwnerImport(
    written: readonly WrittenRow[],
    opts: { manager: EntityManager; tenantId: string; userId?: string | null; audit?: AuditSourceOptions },
  ) {
    const { manager, tenantId, userId } = opts;
    const rows = written.filter(({ raw }) => Object.keys(raw).some((key) => /^(business|it)_owner_email_/.test(key)));
    if (rows.length === 0) return;
    const userByEmail = await usersByEmail(manager, tenantId);

    for (const { id: appId, raw: row } of rows) {
      // The load holds every application it wrote: FOR NO KEY UPDATE since it found it (by its id, its
      // name or as "Update APP-n"), or made by it. The other writers of the owners lock the application
      // FOR UPDATE first and wait for the import. No stronger lock here: a page holding the application
      // FOR KEY SHARE waits on the document the import wrote, and would wait in a cycle.
      const ownerRepo = manager.getRepository(ApplicationOwner);
      const beforeRows = await ownerRepo.find({ where: { application_id: appId, tenant_id: tenantId } as any });

      // Owners named by the columns (deduped by owner type + user to avoid unique violations); blank
      // cells keep the stored owners of their type, `-` alone empties it.
      const ownerKeys = csvOwnerKeys(row, userByEmail, beforeRows.map((r) => `${r.owner_type}:${r.user_id}`));
      if (sameKeys(beforeRows.map((r) => `${r.owner_type}:${r.user_id}`), ownerKeys)) continue;
      const newOwners = ownerKeys.map((key) => {
        const [owner_type, user_id] = key.split(':') as ['business' | 'it', string];
        return { user_id, owner_type };
      });

      // Clear existing owners
      await manager.query(`DELETE FROM application_owners WHERE application_id = $1 AND tenant_id = $2`, [appId, tenantId]);

      // Insert new owners
      let afterRows: ApplicationOwner[] = [];
      if (newOwners.length > 0) {
        afterRows = await ownerRepo.save(
          newOwners.map((o) => ownerRepo.create({
            application_id: appId,
            user_id: o.user_id,
            owner_type: o.owner_type,
          })),
        );
      }

      const beforeState = beforeRows.map((r) => `${r.owner_type}:${r.user_id}`).sort();
      const afterState = afterRows.map((r) => `${r.owner_type}:${r.user_id}`).sort();
      if (JSON.stringify(beforeState) !== JSON.stringify(afterState)) {
        await this.audit.log(
          {
            table: 'application_owners',
            recordId: appId,
            action: 'update',
            before: beforeRows.map((r) => ({ user_id: r.user_id, owner_type: r.owner_type })),
            after: afterRows.map((r) => ({ user_id: r.user_id, owner_type: r.owner_type })),
            userId: userId ?? null,
            source: opts.audit?.source,
            sourceRef: opts.audit?.sourceRef ?? null,
          },
          { manager },
        );
      }
    }
  }

  /**
   * The data residency the rows the load wrote give, on the application each row wrote (by its id): a
   * file without the column, or a blank cell, leaves residency alone; `-` clears it; the codes of a
   * filled cell are the whole list.
   */
  private async handleDataResidencyImport(
    written: readonly WrittenRow[],
    opts: { manager: EntityManager; tenantId: string; userId?: string | null; audit?: AuditSourceOptions },
  ) {
    const { manager, tenantId, userId } = opts;

    for (const { id: appId, raw: row } of written) {
      const codes = csvResidencyCodes(row);
      if (!codes) continue;

      const residencyRepo = manager.getRepository(ApplicationDataResidency);
      const beforeRows = await residencyRepo.find({ where: { application_id: appId, tenant_id: tenantId } as any });

      const beforeState = [...new Set(beforeRows.map((row) => row.country_iso.trim().toUpperCase()))].sort();
      const requestedState = [...new Set(codes)].sort();
      if (JSON.stringify(beforeState) === JSON.stringify(requestedState)) continue;

      // Clear existing residency
      await manager.query(`DELETE FROM application_data_residency WHERE application_id = $1 AND tenant_id = $2`, [appId, tenantId]);

      // Insert new residency
      const afterRows = requestedState.length === 0 ? [] : await residencyRepo.save(
        requestedState.map((iso) => residencyRepo.create({
          application_id: appId,
          tenant_id: tenantId,
          country_iso: iso,
        })),
      );

      const afterState = afterRows.map((r) => r.country_iso).sort();
      if (JSON.stringify(beforeState) !== JSON.stringify(afterState)) {
        await this.audit.log(
          {
            table: 'application_data_residency',
            recordId: appId,
            action: 'update',
            before: beforeRows.map((r) => ({ country_iso: r.country_iso })),
            after: afterRows.map((r) => ({ country_iso: r.country_iso })),
            userId: userId ?? null,
            source: opts.audit?.source,
            sourceRef: opts.audit?.sourceRef ?? null,
          },
          { manager },
        );
      }
    }
  }

  /**
   * Get field metadata and presets for frontend display.
   */
  getFieldInfo(): { fields: CsvFieldInfo[]; presets: Array<{ name: string; label: string; fields: string[] }> } {
    const fields = csvConfigForVulnerabilityFeed(applicationCsvConfig).fields
      .filter((f) => f.exportable !== false || f.importable !== false)
      .map((f) => ({
        csvColumn: f.csvColumn,
        label: f.label ?? f.csvColumn,
        type: f.type,
        exportable: f.exportable !== false,
        importable: f.importable !== false,
        required: f.required ?? false,
        group: f.group,
        enumValues: f.enumValues,
      }));

    const presets = (applicationCsvConfig.exportPresets ?? []).map((p) => ({
      name: p.name,
      label: p.label,
      fields: p.fields,
    }));

    return { fields, presets };
  }
}

/** The applications a lookalike decision updates, in id order. */
function updateTargets(decided: ReturnType<typeof decideLookalikes>): string[] {
  return [...new Set([...decided.decisions.values()].filter((decision) => decision.action === 'update').map((decision) => String(decision.id)))].sort();
}
