import type { CsvLanguage } from '../common/csv-sheet';
import type { AuditSourceOptions } from '../audit/audit.service';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import { PortfolioProject } from './portfolio-project.entity';
import {
  CsvEntityConfig,
  CsvExportService,
  CsvImportService,
  CsvCallerAccess,
  CsvImportParams,
  CsvExportResult,
  CsvImportResult,
  CsvFieldInfo,
} from '../common/csv';
import type { ExportFileFormat } from '../common/xlsx';
import { portfolioProjectCsvConfig } from './portfolio-project-csv.config';
import { inIdOrder } from '../common/pagination';
import { IntegratedDocumentsService } from '../knowledge/integrated-documents.service';
import { loadLegacyColumnTexts, repairBeforeSlotWrite } from './portfolio-csv-document-slots';

/**
 * Service for importing and exporting Portfolio Projects via CSV
 */
@Injectable()
export class PortfolioProjectsCsvService {
  constructor(
    @InjectRepository(PortfolioProject) private readonly projects: Repository<PortfolioProject>,
    private readonly exportSvc: CsvExportService,
    private readonly importSvc: CsvImportService,
    private readonly integratedDocs: IntegratedDocumentsService,
  ) {}

  private buildCsvConfig(): CsvEntityConfig {
    const baseConfig = portfolioProjectCsvConfig;

    // The purpose is a document, written after the record (`afterCommit`). It stays on the record as
    // the property the file gives (no column: the save leaves it out), so the record's history row
    // holds the stored purpose and the file's, and tells a change only when they differ (Q1 of 26.11.9).
    return {
      ...baseConfig,
      afterCommit: async (entities: any[], context, written) => {
        const rowOf = new Map((written ?? []).map(({ row, entity }) => [entity, row]));
        for (const entity of entities) {
          const source = {
            id: entity.id,
            tenant_id: entity.tenant_id || context.tenantId,
            item_number: entity.item_number ?? null,
            name: entity.name || '',
          };

          // A project with no purpose document yet gets it as its screen makes it, first.
          const row = rowOf.get(entity);
          const purpose = entity.purpose ?? null;
          let writePurpose = Object.prototype.hasOwnProperty.call(entity, 'purpose');
          if (writePurpose && row && !row.isInsert) {
            writePurpose = await repairBeforeSlotWrite(
              this.integratedDocs, 'projects', String(entity.id), 'purpose',
              purpose, row.existingEntity?.purpose, context,
            );
          }

          await this.integratedDocs.provisionForProject(
            source,
            {
              purpose,
            },
            context.userId ?? null,
            { manager: context.manager, audit: context.audit },
          );

          if (writePurpose) {
            await this.integratedDocs.writeSourceSlotContent(
              'projects',
              source,
              'purpose',
              purpose,
              context.userId ?? null,
              { manager: context.manager, logSourceActivity: false, audit: context.audit },
            );
          }

          await this.integratedDocs.syncTitles(
            'projects',
            source,
            context.userId ?? null,
            { manager: context.manager, audit: context.audit },
          );
        }

        await baseConfig.afterCommit?.(entities, context);
      },
    };
  }

  private async hydrateManagedBodies(
    projects: PortfolioProject[],
    manager: EntityManager,
    tenantId: string,
  ): Promise<void> {
    const projectIds = projects.map((project) => project.id).filter(Boolean);
    if (projectIds.length === 0) {
      return;
    }

    const rows = await manager.query<Array<{
      source_entity_id: string;
      content_markdown: string | null;
    }>>(
      `SELECT b.source_entity_id::text AS source_entity_id,
              d.content_markdown
       FROM integrated_document_bindings b
       JOIN documents d ON d.id = b.document_id AND d.tenant_id = b.tenant_id
       WHERE b.tenant_id = $1
         AND b.source_entity_type = 'projects'
         AND b.source_entity_id = ANY($2::uuid[])
         AND b.slot_key = 'purpose'`,
      [tenantId, projectIds],
    );

    const purposeByProjectId = new Map<string, string | null>();
    for (const row of rows) {
      purposeByProjectId.set(row.source_entity_id, row.content_markdown ?? '');
    }

    // A project with no purpose document keeps its text in the table's column the documents replaced:
    // the export gives it as the project's screen shows it, and not an empty cell.
    const withoutDocument = new Map<string, string[]>();
    for (const project of projects) {
      if (!purposeByProjectId.has(project.id)) withoutDocument.set(project.id, ['purpose']);
    }
    const legacy = await loadLegacyColumnTexts(manager, tenantId, 'portfolio_projects', withoutDocument);

    for (const project of projects) {
      project.purpose = purposeByProjectId.get(project.id) ?? legacy.get(project.id)?.purpose ?? '';
    }
  }

  /**
   * Export portfolio projects to CSV format.
   */
  async export<F extends ExportFileFormat = 'csv'>(opts: {
    manager: EntityManager;
    tenantId: string;
    /** The screen language: separator, days, decimal mark and yes or no (`csv-sheet`). */
    language: CsvLanguage;
    scope?: 'template' | 'data';
    fields?: string[];
    preset?: string;
    status?: string;
    /**
     * The rows of the list the screen shows, in its order (`listIds` of the list's query, every
     * page): only these, in this order. Absent: the whole register (API scripts).
     */
    ids?: string[];
    /** `csv` (default) or `xlsx` (data only: a template is CSV). */
    format?: F;
  }): Promise<CsvExportResult<F>> {
    const { manager, tenantId, scope, fields, preset, status, ids } = opts;

    // Build query for projects
    let queryBuilder = manager
      .getRepository(PortfolioProject)
      .createQueryBuilder('project')
      .where('project.tenant_id = :tenantId', { tenantId });

    // Filter by status if specified (`all`, sent by the list's export, means every status)
    if (status && status !== 'all') {
      queryBuilder = queryBuilder.andWhere('project.status = :status', { status });
    }

    if (ids) queryBuilder = queryBuilder.andWhere(ids.length ? 'project.id = ANY(:ids)' : 'FALSE', { ids });
    queryBuilder = queryBuilder.orderBy('project.created_at', 'DESC');

    // Get projects (empty for template export), in the list's order when it gives them
    const read = scope === 'template' ? [] : await queryBuilder.getMany();
    const projects = ids ? inIdOrder(read, ids) : read;
    if (scope !== 'template' && projects.length > 0) {
      await this.hydrateManagedBodies(projects, manager, tenantId);
    }

    return this.exportSvc.export(this.buildCsvConfig(), projects, {
      manager,
      tenantId,
      scope,
      fields,
      preset,
      language: opts.language,
      format: opts.format,
    });
  }

  /**
   * Import portfolio projects from CSV file.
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
    return this.importSvc.import(this.buildCsvConfig(), file, params, opts);
  }

  /**
   * Get field metadata and presets for frontend display.
   */
  getFieldInfo(): { fields: CsvFieldInfo[]; presets: Array<{ name: string; label: string; fields: string[] }> } {
    const fields = portfolioProjectCsvConfig.fields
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

    const presets = (portfolioProjectCsvConfig.exportPresets ?? []).map((p) => ({
      name: p.name,
      label: p.label,
      fields: p.fields,
    }));

    return { fields, presets };
  }
}
